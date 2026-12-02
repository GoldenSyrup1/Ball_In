'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');

const { createApp } = require('../src/app.js');
const { getDb } = require('../src/db');
const { seed } = require('../src/db/seed');

function setup() {
  const db = getDb(':memory:');
  seed(db);
  const app = createApp(db);
  return { db, app };
}

// Buys 10 as seller-1, lists the holding, and has buyer-1 offer 2000.
async function makeOffer(app) {
  const buy = await request(app).post('/products/1/buy').set('X-User-Id', 'seller-1').send({ quantity: 10 });
  const listing = await request(app).post(`/holdings/${buy.body.id}/list`).set('X-User-Id', 'seller-1');
  const offer = await request(app)
    .post(`/listings/${listing.body.id}/offers`)
    .set('X-User-Id', 'buyer-1')
    .send({ offerPriceCents: 2000 });
  return { holdingId: buy.body.id, listingId: listing.body.id, offerId: offer.body.id };
}

test('end-to-end happy path', async () => {
  const { db, app } = setup();

  let res = await request(app).get('/products/1/pool');
  assert.equal(res.status, 200);
  assert.equal(res.body.poolQuantity, 30);

  const buy = await request(app).post('/products/1/buy').set('X-User-Id', 'seller-1').send({ quantity: 10 });
  assert.equal(buy.status, 201);
  assert.equal(buy.body.unitCostCents, 1500);

  res = await request(app).get('/products/1/pool');
  assert.equal(res.body.poolQuantity, 40);

  const listing = await request(app).post(`/holdings/${buy.body.id}/list`).set('X-User-Id', 'seller-1');
  assert.equal(listing.status, 201);
  assert.equal(listing.body.status, 'open');

  const offer = await request(app)
    .post(`/listings/${listing.body.id}/offers`)
    .set('X-User-Id', 'buyer-1')
    .send({ offerPriceCents: 2000 });
  assert.equal(offer.status, 201);
  assert.equal(offer.body.status, 'pending');

  const accept = await request(app).post(`/offers/${offer.body.id}/accept`).set('X-User-Id', 'seller-1');
  assert.equal(accept.status, 200);
  assert.equal(accept.body.feeCents, 100);
  assert.equal(accept.body.netToSellerCents, 1900);
  assert.equal(accept.body.profitCents, 500);
  assert.equal(accept.body.status, 'fulfilled');

  res = await request(app).get('/products/1/pool');
  assert.equal(res.body.poolQuantity, 39);

  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sales').get().n, 1);
  assert.equal(db.prepare('SELECT status FROM offers WHERE id = ?').get(offer.body.id).status, 'accepted');
  assert.equal(db.prepare('SELECT status FROM listings WHERE id = ?').get(listing.body.id).status, 'sold');
});

test('decline authorization', async () => {
  const { db, app } = setup();
  const { listingId, offerId } = await makeOffer(app);
  const offerStatus = () => db.prepare('SELECT status FROM offers WHERE id = ?').get(offerId).status;

  let res = await request(app).post(`/offers/${offerId}/decline`).set('X-User-Id', 'intruder');
  assert.equal(res.status, 403);
  assert.equal(res.body.error, 'ListingSellerMismatchError');
  assert.equal(offerStatus(), 'pending');

  res = await request(app).post(`/offers/${offerId}/decline`).set('X-User-Id', 'buyer-1');
  assert.equal(res.status, 403);
  assert.equal(offerStatus(), 'pending');

  res = await request(app).post(`/offers/${offerId}/decline`).set('X-User-Id', 'seller-1');
  assert.equal(res.status, 200);
  assert.equal(offerStatus(), 'declined');
  assert.equal(db.prepare('SELECT status FROM listings WHERE id = ?').get(listingId).status, 'open');
});

test('accept ignores a client-supplied fee rate', async () => {
  const { app } = setup();
  const { offerId } = await makeOffer(app);
  const res = await request(app)
    .post(`/offers/${offerId}/accept`)
    .set('X-User-Id', 'seller-1')
    .send({ feeRatePercent: 0 });
  assert.equal(res.status, 200);
  assert.equal(res.body.feeCents, 100);
});

test('error mapping', async () => {
  const { app } = setup();
  let res;

  res = await request(app).post('/products/1/buy').set('X-User-Id', 'seller-1').send({ quantity: 0 });
  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'InvalidQuantityError');

  res = await request(app).post('/products/1/buy').send({ quantity: 1 });
  assert.equal(res.status, 401);
  assert.equal(res.body.error, 'MissingUserIdError');

  res = await request(app).get('/products/abc/pool');
  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'InvalidIdError');

  res = await request(app).get('/products/999/pool');
  assert.equal(res.status, 404);
  assert.equal(res.body.error, 'ProductNotFoundError');

  res = await request(app).post('/products/999/buy').set('X-User-Id', 'seller-1').send({ quantity: 1 });
  assert.equal(res.status, 404);
  assert.equal(res.body.error, 'ProductNotFoundError');

  res = await request(app).post('/offers/9999/accept').set('X-User-Id', 'seller-1');
  assert.equal(res.status, 404);
  assert.equal(res.body.error, 'OfferNotFoundError');

  const { holdingId, listingId, offerId } = await makeOffer(app);

  res = await request(app).post(`/holdings/${holdingId}/list`).set('X-User-Id', 'intruder');
  assert.equal(res.status, 403);
  assert.equal(res.body.error, 'HoldingOwnershipError');

  res = await request(app).post(`/offers/${offerId}/accept`).set('X-User-Id', 'seller-1');
  assert.equal(res.status, 200);

  res = await request(app).post(`/offers/${offerId}/accept`).set('X-User-Id', 'seller-1');
  assert.equal(res.status, 409);
  assert.equal(res.body.error, 'OfferNotPendingError');

  res = await request(app)
    .post(`/listings/${listingId}/offers`)
    .set('X-User-Id', 'buyer-2')
    .send({ offerPriceCents: 2000 });
  assert.equal(res.status, 409);
  assert.equal(res.body.error, 'ListingNotOpenError');

  res = await request(app)
    .post('/products/1/buy')
    .set('X-User-Id', 'seller-1')
    .set('Content-Type', 'application/json')
    .send('{bad');
  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'InvalidJsonError');
});

test('body identity fallback for sellerUserId', async () => {
  const { app } = setup();
  const buy = await request(app).post('/products/1/buy').set('X-User-Id', 'seller-1').send({ quantity: 10 });
  const res = await request(app).post(`/holdings/${buy.body.id}/list`).send({ sellerUserId: 'seller-1' });
  assert.equal(res.status, 201);
});

test('500 does not leak internals', async () => {
  const { db, app } = setup();
  db.close();
  const original = console.error;
  console.error = () => {};
  try {
    const res = await request(app).get('/products/1/pool');
    assert.equal(res.status, 500);
    assert.deepEqual(res.body, { error: 'InternalError', message: 'Internal server error' });
  } finally {
    console.error = original;
  }
});
