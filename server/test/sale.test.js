'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fc = require('fast-check');
const { getDb } = require('../src/db/index.js');
const { seed } = require('../src/db/seed.js');
const { buyIntoInventory } = require('../src/models/inventory.js');
const { createListing } = require('../src/models/listing.js');
const { createOffer, declineOffer } = require('../src/models/offer.js');
const { computeFee } = require('../src/services/feeEngine.js');
const { acceptOffer } = require('../src/models/sale.js');

const RATE = 20;

// Fresh in-memory DB with one holding (10 units, unit cost 1500) and one open listing.
function setup() {
  const db = getDb(':memory:');
  seed(db);
  const { id: holdingId } = buyIntoInventory(db, 1, 'seller-1', 10);
  const listing = createListing(db, holdingId, 'seller-1');
  return { db, holdingId, listing };
}

function expectError(fn, name) {
  assert.throws(fn, (err) => {
    assert.strictEqual(err.name, name);
    return true;
  });
}

const saleCount = (db) => db.prepare('SELECT COUNT(*) AS n FROM sales').get().n;
const offerStatus = (db, id) => db.prepare('SELECT status FROM offers WHERE id = ?').get(id).status;
const listingStatus = (db, id) => db.prepare('SELECT status FROM listings WHERE id = ?').get(id).status;

test('Test 1 — happy path settles the sale with the full return shape', () => {
  const { db, holdingId, listing } = setup();
  const offer = createOffer(db, listing.id, 'buyer-1', 2000);
  const sale = acceptOffer(db, offer.id, 'seller-1', RATE);

  assert.strictEqual(typeof sale.id, 'number');
  assert.strictEqual(typeof sale.createdAt, 'string');
  assert.deepStrictEqual(sale, {
    id: sale.id,
    offerId: offer.id,
    listingId: listing.id,
    holdingId,
    productId: 1,
    buyerId: 'buyer-1',
    sellerId: 'seller-1',
    quantity: 1,
    salePriceCents: 2000,
    unitCostCents: 1500,
    profitCents: 500,
    feeCents: 100,
    netToSellerCents: 1900,
    status: 'fulfilled',
    createdAt: sale.createdAt,
    autoDeclinedOfferIds: [],
  });

  const row = db.prepare('SELECT * FROM sales WHERE id = ?').get(sale.id);
  assert.ok(row);
  assert.strictEqual(row.offer_id, offer.id);
  assert.strictEqual(row.sale_price_cents, 2000);
  assert.strictEqual(row.unit_cost_cents, 1500);
  assert.strictEqual(row.profit_cents, 500);
  assert.strictEqual(row.fee_cents, 100);
  assert.strictEqual(row.net_to_seller_cents, 1900);
  assert.strictEqual(row.status, 'fulfilled');
  assert.strictEqual(row.created_at, sale.createdAt);

  assert.strictEqual(offerStatus(db, offer.id), 'accepted');
  assert.strictEqual(listingStatus(db, listing.id), 'sold');

  const fee = computeFee({ salePriceCents: 2000, unitCostCents: 1500, feeRatePercent: RATE });
  assert.strictEqual(sale.profitCents, fee.profitCents);
  assert.strictEqual(sale.feeCents, fee.feeCents);
  assert.strictEqual(sale.netToSellerCents, fee.netToSellerCents);
});

test('Test 2 — loss and break-even sales carry no fee', () => {
  {
    const { db, listing } = setup();
    const offer = createOffer(db, listing.id, 'buyer-1', 1000);
    const sale = acceptOffer(db, offer.id, 'seller-1', RATE);
    assert.strictEqual(sale.feeCents, 0);
    assert.strictEqual(sale.netToSellerCents, 1000);
  }
  {
    const { db, listing } = setup();
    const offer = createOffer(db, listing.id, 'buyer-1', 1500);
    const sale = acceptOffer(db, offer.id, 'seller-1', RATE);
    assert.strictEqual(sale.feeCents, 0);
    assert.strictEqual(sale.netToSellerCents, 1500);
  }
});

test('Test 3 — accepting twice throws OfferNotPendingError and adds no second sale', () => {
  const { db, listing } = setup();
  const offer = createOffer(db, listing.id, 'buyer-1', 2000);
  acceptOffer(db, offer.id, 'seller-1', RATE);
  expectError(() => acceptOffer(db, offer.id, 'seller-1', RATE), 'OfferNotPendingError');
  assert.strictEqual(saleCount(db), 1);
});

test('Test 4 — accepting a declined offer throws OfferNotPendingError', () => {
  const { db, listing } = setup();
  const offer = createOffer(db, listing.id, 'buyer-1', 2000);
  declineOffer(db, offer.id);
  expectError(() => acceptOffer(db, offer.id, 'seller-1', RATE), 'OfferNotPendingError');
  assert.strictEqual(saleCount(db), 0);
  assert.strictEqual(listingStatus(db, listing.id), 'open');
});

test('Test 5 — missing offer throws OfferNotFoundError', () => {
  const { db } = setup();
  expectError(() => acceptOffer(db, 9999, 'seller-1', RATE), 'OfferNotFoundError');
});

test('Test 6 — non-owner throws ListingSellerMismatchError and changes nothing', () => {
  const { db, listing } = setup();
  const offer = createOffer(db, listing.id, 'buyer-1', 2000);
  expectError(() => acceptOffer(db, offer.id, 'someone-else', RATE), 'ListingSellerMismatchError');
  assert.strictEqual(saleCount(db), 0);
  assert.strictEqual(offerStatus(db, offer.id), 'pending');
  assert.strictEqual(listingStatus(db, listing.id), 'open');
});

test('Test 7 — buyer acting as seller throws ListingSellerMismatchError', () => {
  const { db, listing } = setup();
  const offer = createOffer(db, listing.id, 'buyer-1', 2000);
  expectError(() => acceptOffer(db, offer.id, 'buyer-1', RATE), 'ListingSellerMismatchError');
});

test('Test 8 — cancelled listing throws ListingNotOpenError', () => {
  const { db, listing } = setup();
  const offer = createOffer(db, listing.id, 'buyer-1', 2000);
  db.prepare("UPDATE listings SET status = 'cancelled' WHERE id = ?").run(listing.id);
  expectError(() => acceptOffer(db, offer.id, 'seller-1', RATE), 'ListingNotOpenError');
  assert.strictEqual(saleCount(db), 0);
});

test('Test 9 — missing listing row throws ListingNotFoundError', () => {
  const { db, listing } = setup();
  const offer = createOffer(db, listing.id, 'buyer-1', 2000);
  db.pragma('foreign_keys = OFF');
  try {
    db.prepare('DELETE FROM listings WHERE id = ?').run(listing.id);
    expectError(() => acceptOffer(db, offer.id, 'seller-1', RATE), 'ListingNotFoundError');
  } finally {
    db.pragma('foreign_keys = ON');
  }
  assert.strictEqual(saleCount(db), 0);
});

test('Test 10 — accepting auto-declines only the other pending offers, ascending', () => {
  const { db, listing } = setup();
  const o1 = createOffer(db, listing.id, 'buyer-1', 1800);
  const o2 = createOffer(db, listing.id, 'buyer-2', 2000);
  const o3 = createOffer(db, listing.id, 'buyer-3', 1900);
  const o4 = createOffer(db, listing.id, 'buyer-4', 1700);
  declineOffer(db, o4.id);

  const sale = acceptOffer(db, o2.id, 'seller-1', RATE);

  assert.deepStrictEqual(sale.autoDeclinedOfferIds, [o1.id, o3.id]);
  assert.strictEqual(offerStatus(db, o1.id), 'declined');
  assert.strictEqual(offerStatus(db, o3.id), 'declined');
  assert.strictEqual(offerStatus(db, o2.id), 'accepted');
  assert.strictEqual(offerStatus(db, o4.id), 'declined');
  assert.ok(!sale.autoDeclinedOfferIds.includes(o4.id));
});

test('Test 11 — accepting on one listing leaves another listing untouched', () => {
  const { db, holdingId, listing: a } = setup();
  const b = createListing(db, holdingId, 'seller-1');
  const offerA = createOffer(db, a.id, 'buyer-1', 2000);
  const offerB = createOffer(db, b.id, 'buyer-2', 2000);

  acceptOffer(db, offerA.id, 'seller-1', RATE);

  assert.strictEqual(listingStatus(db, a.id), 'sold');
  assert.strictEqual(listingStatus(db, b.id), 'open');
  assert.strictEqual(offerStatus(db, offerB.id), 'pending');
});

test('Test 12 — invalid fee rate throws InvalidFeeInputError and rolls back', () => {
  const { db, listing } = setup();
  const offer = createOffer(db, listing.id, 'buyer-1', 2000);
  const sibling = createOffer(db, listing.id, 'buyer-2', 1900);

  for (const rate of [150, 12.5]) {
    expectError(() => acceptOffer(db, offer.id, 'seller-1', rate), 'InvalidFeeInputError');
  }

  assert.strictEqual(saleCount(db), 0);
  assert.strictEqual(offerStatus(db, offer.id), 'pending');
  assert.strictEqual(listingStatus(db, listing.id), 'open');
  assert.strictEqual(offerStatus(db, sibling.id), 'pending');
});

test('Test 13 — failure after the sale insert rolls back every write', () => {
  const { db, listing } = setup();
  const offer = createOffer(db, listing.id, 'buyer-1', 2000);
  const sibling = createOffer(db, listing.id, 'buyer-2', 1900);

  db.exec(
    "CREATE TEMP TRIGGER force_fail BEFORE UPDATE OF status ON listings WHEN NEW.status = 'sold' BEGIN SELECT RAISE(ABORT, 'forced failure'); END;"
  );
  try {
    assert.throws(() => acceptOffer(db, offer.id, 'seller-1', RATE));
    assert.strictEqual(saleCount(db), 0);
    assert.strictEqual(offerStatus(db, offer.id), 'pending');
    assert.strictEqual(listingStatus(db, listing.id), 'open');
    assert.strictEqual(offerStatus(db, sibling.id), 'pending');
  } finally {
    db.exec('DROP TRIGGER IF EXISTS force_fail');
  }
});

// Feature: accept-offer, Property 1: Settlement matches the fee engine and conserves money
// **Validates: Requirements 1.1, 2.1, 2.2, 2.4**
test('Property 1 — settlement matches computeFee and net + fee equals sale price', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 1, max: 100000 }),
      fc.integer({ min: 0, max: 100 }),
      (price, rate) => {
        const { db, listing } = setup();
        const offer = createOffer(db, listing.id, 'buyer-1', price);
        const sale = acceptOffer(db, offer.id, 'seller-1', rate);
        const row = db.prepare('SELECT * FROM sales WHERE id = ?').get(sale.id);
        const expected = computeFee({ salePriceCents: price, unitCostCents: 1500, feeRatePercent: rate });

        assert.strictEqual(sale.netToSellerCents + sale.feeCents, sale.salePriceCents);
        assert.strictEqual(row.net_to_seller_cents + row.fee_cents, row.sale_price_cents);

        for (const v of [
          sale.salePriceCents, sale.unitCostCents, sale.profitCents, sale.feeCents, sale.netToSellerCents,
          row.sale_price_cents, row.unit_cost_cents, row.profit_cents, row.fee_cents, row.net_to_seller_cents,
        ]) {
          assert.ok(Number.isInteger(v));
        }

        assert.strictEqual(sale.profitCents, expected.profitCents);
        assert.strictEqual(sale.feeCents, expected.feeCents);
        assert.strictEqual(sale.netToSellerCents, expected.netToSellerCents);
        assert.strictEqual(row.profit_cents, expected.profitCents);
        assert.strictEqual(row.fee_cents, expected.feeCents);
        assert.strictEqual(row.net_to_seller_cents, expected.netToSellerCents);
      }
    ),
    { numRuns: 200 }
  );
});

// Feature: accept-offer, Property 2: Accepting one offer settles the whole listing
// **Validates: Requirements 1.2, 1.3, 3.1, 3.2**
test('Property 2 — accepting one offer settles the whole listing', () => {
  fc.assert(
    fc.property(
      fc.array(fc.integer({ min: 1, max: 100000 }), { minLength: 1, maxLength: 8 }),
      fc.nat(),
      (prices, rawIndex) => {
        const n = prices.length;
        const chosenIdx = rawIndex % n;
        const { db, listing } = setup();
        const ids = prices.map((p, i) => createOffer(db, listing.id, `buyer-${i + 1}`, p).id);
        const chosenId = ids[chosenIdx];

        const sale = acceptOffer(db, chosenId, 'seller-1', RATE);

        const accepted = db
          .prepare("SELECT id FROM offers WHERE listing_id = ? AND status = 'accepted'")
          .all(listing.id);
        assert.deepStrictEqual(accepted.map((r) => r.id), [chosenId]);
        assert.strictEqual(listingStatus(db, listing.id), 'sold');

        const others = ids.filter((id) => id !== chosenId).sort((a, b) => a - b);
        for (const id of others) assert.strictEqual(offerStatus(db, id), 'declined');

        assert.strictEqual(sale.autoDeclinedOfferIds.length, n - 1);
        assert.deepStrictEqual(sale.autoDeclinedOfferIds, others);
        assert.strictEqual(saleCount(db), 1);
      }
    ),
    { numRuns: 200 }
  );
});
