'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { getDb } = require('../src/db/index.js');
const { seed } = require('../src/db/seed.js');
const { buyIntoInventory } = require('../src/models/inventory.js');
const { createListing } = require('../src/models/listing.js');
const {
  createOffer,
  declineOffer,
  InvalidOfferPriceError,
  ListingNotFoundError,
  ListingNotOpenError,
  OfferNotFoundError,
  OfferNotPendingError,
} = require('../src/models/offer.js');

// Fresh in-memory DB with one open listing (asking price 1500).
function setup() {
  const db = getDb(':memory:');
  seed(db);
  const { id: holdingId } = buyIntoInventory(db, 1, 'demo-user', 10);
  const listing = createListing(db, holdingId, 'demo-user');
  return { db, listing };
}

function expectError(fn, name) {
  assert.throws(fn, (err) => {
    assert.strictEqual(err.name, name);
    return true;
  });
}

function offerCount(db) {
  return db.prepare('SELECT COUNT(*) AS n FROM offers').get().n;
}

test('Test 1 — createOffer happy path returns correct shape and stores row', () => {
  const { db, listing } = setup();
  const offer = createOffer(db, listing.id, 'buyer-1', 1200);

  assert.ok(offer.id);
  assert.strictEqual(offer.listingId, listing.id);
  assert.strictEqual(offer.buyerId, 'buyer-1');
  assert.strictEqual(offer.offerPriceCents, 1200);
  assert.strictEqual(offer.status, 'pending');
  assert.ok(typeof offer.createdAt === 'string');

  const row = db.prepare('SELECT * FROM offers WHERE id = ?').get(offer.id);
  assert.ok(row);
  assert.strictEqual(row.listing_id, listing.id);
  assert.strictEqual(row.buyer_id, 'buyer-1');
  assert.strictEqual(row.offer_price_cents, 1200);
  assert.strictEqual(row.status, 'pending');
  assert.strictEqual(row.created_at, offer.createdAt);
});

test('Test 2 — two buyers can both offer on the same listing', () => {
  const { db, listing } = setup();
  createOffer(db, listing.id, 'buyer-1', 1200);
  createOffer(db, listing.id, 'buyer-2', 1300);

  const rows = db.prepare('SELECT * FROM offers WHERE listing_id = ?').all(listing.id);
  assert.strictEqual(rows.length, 2);
  assert.ok(rows.every((r) => r.status === 'pending'));
});

test('Test 3 — offer below unit cost is accepted as pending', () => {
  const { db, listing } = setup();
  const offer = createOffer(db, listing.id, 'buyer-1', 800);
  assert.strictEqual(offer.status, 'pending');
  assert.strictEqual(offer.offerPriceCents, 800);
});

test('Test 4 — invalid prices are rejected and no row is written', () => {
  const { db, listing } = setup();
  for (const bad of [0, -5, 12.5, '1200', null, NaN]) {
    expectError(() => createOffer(db, listing.id, 'buyer-1', bad), 'InvalidOfferPriceError');
  }
  assert.strictEqual(offerCount(db), 0);
});

test('Test 5 — non-existent listing throws ListingNotFoundError', () => {
  const { db } = setup();
  expectError(() => createOffer(db, 9999, 'buyer-1', 1200), 'ListingNotFoundError');
  assert.strictEqual(offerCount(db), 0);
});

test('Test 6 — non-open listing throws ListingNotOpenError and writes no row', () => {
  const { db, listing } = setup();
  db.prepare("UPDATE listings SET status = 'sold' WHERE id = ?").run(listing.id);
  expectError(() => createOffer(db, listing.id, 'buyer-1', 1200), 'ListingNotOpenError');
  assert.strictEqual(offerCount(db), 0);
});

test('Test 7 — declineOffer happy path sets status declined', () => {
  const { db, listing } = setup();
  const offer = createOffer(db, listing.id, 'buyer-1', 1200);
  const result = declineOffer(db, offer.id);

  assert.strictEqual(result.status, 'declined');
  assert.strictEqual(result.id, offer.id);
  const row = db.prepare('SELECT status FROM offers WHERE id = ?').get(offer.id);
  assert.strictEqual(row.status, 'declined');
});

test('Test 8 — declineOffer leaves listing open and allows new offers', () => {
  const { db, listing } = setup();
  const offer = createOffer(db, listing.id, 'buyer-1', 1200);
  declineOffer(db, offer.id);

  const row = db.prepare('SELECT status FROM listings WHERE id = ?').get(listing.id);
  assert.strictEqual(row.status, 'open');

  const next = createOffer(db, listing.id, 'buyer-2', 1400);
  assert.strictEqual(next.status, 'pending');
});

test('Test 9 — non-existent offer throws OfferNotFoundError', () => {
  const { db } = setup();
  expectError(() => declineOffer(db, 9999), 'OfferNotFoundError');
});

test('Test 10 — non-pending offers throw OfferNotPendingError and are unchanged', () => {
  const { db, listing } = setup();

  const declined = createOffer(db, listing.id, 'buyer-1', 1200);
  declineOffer(db, declined.id);
  expectError(() => declineOffer(db, declined.id), 'OfferNotPendingError');

  const accepted = createOffer(db, listing.id, 'buyer-2', 1300);
  db.prepare("UPDATE offers SET status = 'accepted' WHERE id = ?").run(accepted.id);
  expectError(() => declineOffer(db, accepted.id), 'OfferNotPendingError');
  const row = db.prepare('SELECT status FROM offers WHERE id = ?').get(accepted.id);
  assert.strictEqual(row.status, 'accepted');
});

test('Test 11 — declining one offer leaves other pending offers pending', () => {
  const { db, listing } = setup();
  const a = createOffer(db, listing.id, 'buyer-1', 1200);
  const b = createOffer(db, listing.id, 'buyer-2', 1300);
  declineOffer(db, a.id);

  const row = db.prepare('SELECT status FROM offers WHERE id = ?').get(b.id);
  assert.strictEqual(row.status, 'pending');
});

// ---------------------------------------------------------------------------
// Property-based tests
// ---------------------------------------------------------------------------
const fc = require('fast-check');

// Feature: offers, Property 1: a valid integer price round-trips exactly
// **Validates: Requirements 1.1, 2.5**
test('Property 1 — a valid integer price round-trips exactly', () => {
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 1000000 }), (price) => {
      const { db, listing } = setup();
      const offer = createOffer(db, listing.id, 'buyer-1', price);
      assert.strictEqual(offer.offerPriceCents, price);

      const row = db.prepare('SELECT offer_price_cents FROM offers WHERE id = ?').get(offer.id);
      assert.ok(row);
      assert.ok(Number.isInteger(row.offer_price_cents));
      assert.strictEqual(row.offer_price_cents, price);
    }),
    { numRuns: 200 }
  );
});

// Feature: offers, Property 2: invalid prices are rejected and write no row
// **Validates: Requirements 2.1, 2.3**
test('Property 2 — invalid prices are rejected and write no row', () => {
  const invalidPrice = fc.oneof(
    fc.integer({ max: -1 }),
    fc.constant(0),
    fc.double().filter((d) => !Number.isInteger(d)),
    fc.string()
  );
  fc.assert(
    fc.property(invalidPrice, (price) => {
      const { db, listing } = setup();
      const before = offerCount(db);
      assert.throws(() => createOffer(db, listing.id, 'buyer-1', price), (err) => {
        assert.strictEqual(err.name, 'InvalidOfferPriceError');
        return true;
      });
      assert.strictEqual(offerCount(db), before);
    }),
    { numRuns: 200 }
  );
});
