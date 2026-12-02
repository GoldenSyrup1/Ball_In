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

// ---- Frontend read routes and static root ----

async function buyAs(app, user, quantity) {
  const res = await request(app).post('/products/1/buy').set('X-User-Id', user).send({ quantity });
  return res.body;
}

test('GET /holdings returns only the caller holdings with quantity > 0, ordered by id', async () => {
  const { app } = setup();
  const h1 = await buyAs(app, 'seller-1', 10);
  await buyAs(app, 'buyer-1', 5);
  const h3 = await buyAs(app, 'seller-1', 3);
  const drained = await buyAs(app, 'seller-1', 1);
  const listed = await request(app).post(`/holdings/${drained.id}/list`).set('X-User-Id', 'seller-1');
  assert.equal(listed.status, 201);

  const res = await request(app).get('/holdings').set('X-User-Id', 'seller-1');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.map((h) => h.id), [h1.id, h3.id]);
  assert.deepEqual(Object.keys(res.body[0]).sort(), ['createdAt', 'id', 'productId', 'quantity', 'unitCostCents']);
  assert.equal(res.body[0].quantity, 10);
  assert.equal(res.body[0].productId, 1);
  assert.ok(!res.body.some((h) => h.id === drained.id));
});

test('GET /holdings without identity gives 401 MissingUserIdError', async () => {
  const { app } = setup();
  const res = await request(app).get('/holdings');
  assert.equal(res.status, 401);
  assert.equal(res.body.error, 'MissingUserIdError');
});

test('GET /listings returns open listings by default and filters by status', async () => {
  const { app } = setup();
  const { holdingId, listingId, offerId } = await makeOffer(app);

  let res = await request(app).get('/listings');
  assert.equal(res.status, 200);
  assert.equal(res.body.length, 1);
  assert.deepEqual(Object.keys(res.body[0]).sort(), [
    'askingPriceCents', 'createdAt', 'holdingId', 'id', 'productId', 'sellerId', 'status',
  ]);
  assert.equal(res.body[0].id, listingId);
  assert.equal(res.body[0].holdingId, holdingId);
  assert.equal(res.body[0].sellerId, 'seller-1');
  assert.equal(res.body[0].status, 'open');

  const accept = await request(app).post(`/offers/${offerId}/accept`).set('X-User-Id', 'seller-1');
  assert.equal(accept.status, 200);

  res = await request(app).get('/listings');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, []);

  res = await request(app).get('/listings?status=sold');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.map((l) => l.id), [listingId]);
  assert.equal(res.body[0].status, 'sold');

  res = await request(app).get('/listings?status=cancelled');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, []);
});

test('GET /listings with invalid status gives 400 InvalidQueryError', async () => {
  const { app } = setup();
  const res = await request(app).get('/listings?status=bogus');
  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'InvalidQueryError');
});

test('GET /offers returns pending offers by role, including unitCostCents', async () => {
  const { app } = setup();
  const first = await makeOffer(app); // buyer-1 pending offer, unit cost 1500

  // Second offer on a new listing, declined.
  const buy2 = await buyAs(app, 'seller-1', 1);
  const l2 = await request(app).post(`/holdings/${buy2.id}/list`).set('X-User-Id', 'seller-1');
  const o2 = await request(app)
    .post(`/listings/${l2.body.id}/offers`).set('X-User-Id', 'buyer-1').send({ offerPriceCents: 1800 });
  const dec = await request(app).post(`/offers/${o2.body.id}/decline`).set('X-User-Id', 'seller-1');
  assert.equal(dec.status, 200);

  // Third offer on another listing, accepted.
  const buy3 = await buyAs(app, 'seller-1', 1);
  const l3 = await request(app).post(`/holdings/${buy3.id}/list`).set('X-User-Id', 'seller-1');
  const o3 = await request(app)
    .post(`/listings/${l3.body.id}/offers`).set('X-User-Id', 'buyer-1').send({ offerPriceCents: 2100 });
  const acc = await request(app).post(`/offers/${o3.body.id}/accept`).set('X-User-Id', 'seller-1');
  assert.equal(acc.status, 200);

  let res = await request(app).get('/offers?role=seller').set('X-User-Id', 'seller-1');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.map((o) => o.id), [first.offerId]);
  assert.deepEqual(Object.keys(res.body[0]).sort(), [
    'buyerId', 'createdAt', 'id', 'listingId', 'offerPriceCents', 'sellerId', 'status', 'unitCostCents',
  ]);
  assert.equal(res.body[0].unitCostCents, 1500);
  assert.equal(res.body[0].offerPriceCents, 2000);
  assert.equal(res.body[0].sellerId, 'seller-1');
  assert.equal(res.body[0].buyerId, 'buyer-1');
  assert.equal(res.body[0].status, 'pending');

  res = await request(app).get('/offers?role=buyer').set('X-User-Id', 'buyer-1');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.map((o) => o.id), [first.offerId]);

  res = await request(app).get('/offers?role=buyer').set('X-User-Id', 'buyer-2');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, []);
});

test('GET /offers rejects missing or invalid role with 400 InvalidQueryError', async () => {
  const { app } = setup();
  let res = await request(app).get('/offers').set('X-User-Id', 'seller-1');
  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'InvalidQueryError');

  res = await request(app).get('/offers?role=admin').set('X-User-Id', 'seller-1');
  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'InvalidQueryError');

  // Query validation runs before identity.
  res = await request(app).get('/offers?role=admin');
  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'InvalidQueryError');
});

test('GET /offers with valid role and no identity gives 401 MissingUserIdError', async () => {
  const { app } = setup();
  const res = await request(app).get('/offers?role=seller');
  assert.equal(res.status, 401);
  assert.equal(res.body.error, 'MissingUserIdError');
});

test('GET / serves the HTML page', async () => {
  const { app } = setup();
  const res = await request(app).get('/');
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'], /text\/html/);
  assert.ok(res.text.includes('Ball-In Demo'));
});
