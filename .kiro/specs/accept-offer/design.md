# Design Document: Accept Offer

## Overview

`server/src/models/sale.js` adds `acceptOffer` to the Ball-In model layer. It follows the conventions in `server/src/models/offer.js`: CommonJS, `'use strict'`, named error classes that set `this.name`, and one `db.transaction(() => {...})()` around every read-then-write sequence.

Key decisions:

- **One transaction for everything.** Lookups, guards, and writes all run inside a single transaction, so a double-accept cannot slip between the status check and the write, and any failure rolls back every write.
- **Guard order is fixed:** offer exists, offer pending, listing exists, seller owns the holding, listing open. A second accept or an accept after decline fails at the pending check, so no second sale is inserted.
- **Fee comes from the fee engine.** `computeFee` receives the caller-supplied `feeRatePercent` unchanged. `InvalidFeeInputError` propagates unchanged and the transaction rolls back. There is no hardcoded rate.
- **No schema change.** The seller is `inventory_holdings.user_id` reached through `listings.holding_id`. Buyer, seller, product, and quantity (always 1) are returned as derived fields and are not stored in `sales`.
- **Loss and break-even sales are valid.** An offer at or below unit cost settles with `feeCents` 0 (business rule 4).
- **Existing errors are reused.** `OfferNotFoundError`, `OfferNotPendingError`, `ListingNotFoundError`, and `ListingNotOpenError` are imported from `./offer.js` and re-exported. Only `ListingSellerMismatchError` is defined in `sale.js`.
- **Out of scope:** HTTP routes and schema changes.

## Architecture

```mermaid
flowchart TD
    Caller --> acceptOffer
    acceptOffer --> T[transaction]
    T --> G1{offer exists?}
    G1 -- no --> E1[OfferNotFoundError]
    G1 -- yes --> G2{pending?}
    G2 -- no --> E2[OfferNotPendingError]
    G2 -- yes --> G3{listing exists?}
    G3 -- no --> E3[ListingNotFoundError]
    G3 -- yes --> G4{holding.user_id == seller?}
    G4 -- no --> E4[ListingSellerMismatchError]
    G4 -- yes --> G5{listing open?}
    G5 -- no --> E5[ListingNotOpenError]
    G5 -- yes --> F[computeFee]
    F --> W[insert sale, accept offer, sell listing, decline siblings]
    W --> R[Sale_Record]
```

```mermaid
stateDiagram-v2
    state "Offer" as O {
        [*] --> pending: createOffer
        pending --> declined: declineOffer or sibling auto-decline
        pending --> accepted: acceptOffer
    }
    state "Listing" as L {
        [*] --> open
        open --> sold: acceptOffer
    }
```

## Components and Interfaces

Module: `server/src/models/sale.js`

```js
'use strict';

const { computeFee } = require('../services/feeEngine');
const {
  OfferNotFoundError, OfferNotPendingError,
  ListingNotFoundError, ListingNotOpenError,
} = require('./offer');

class ListingSellerMismatchError extends Error {
  constructor(msg) { super(msg); this.name = 'ListingSellerMismatchError'; }
}

function acceptOffer(db, offerId, sellerUserId, feeRatePercent) {
  return db.transaction(() => {
    const offer = db.prepare('SELECT * FROM offers WHERE id = ?').get(offerId);
    if (!offer) throw new OfferNotFoundError(`Offer ${offerId} not found`);
    if (offer.status !== 'pending') throw new OfferNotPendingError(`Offer ${offerId} is not pending`);

    const listing = db.prepare('SELECT * FROM listings WHERE id = ?').get(offer.listing_id);
    if (!listing) throw new ListingNotFoundError(`Listing ${offer.listing_id} not found`);
    const holding = db.prepare('SELECT * FROM inventory_holdings WHERE id = ?').get(listing.holding_id);
    if (holding.user_id !== sellerUserId) {
      throw new ListingSellerMismatchError(`User ${sellerUserId} does not own listing ${listing.id}`);
    }
    if (listing.status !== 'open') throw new ListingNotOpenError(`Listing ${listing.id} is not open`);

    const fee = computeFee({
      salePriceCents: offer.offer_price_cents,
      unitCostCents: holding.unit_cost_cents,
      feeRatePercent,
    });

    const createdAt = new Date().toISOString();
    const result = db.prepare(
      `INSERT INTO sales (offer_id, sale_price_cents, unit_cost_cents, profit_cents,
                          fee_cents, net_to_seller_cents, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'fulfilled', ?)`
    ).run(offer.id, offer.offer_price_cents, holding.unit_cost_cents,
          fee.profitCents, fee.feeCents, fee.netToSellerCents, createdAt);

    db.prepare("UPDATE offers SET status = 'accepted' WHERE id = ?").run(offer.id);
    db.prepare("UPDATE listings SET status = 'sold' WHERE id = ?").run(listing.id);

    const autoDeclinedOfferIds = db.prepare(
      "SELECT id FROM offers WHERE listing_id = ? AND status = 'pending' AND id != ? ORDER BY id ASC"
    ).all(listing.id, offer.id).map((r) => r.id);
    db.prepare(
      "UPDATE offers SET status = 'declined' WHERE listing_id = ? AND status = 'pending' AND id != ?"
    ).run(listing.id, offer.id);

    return {
      id: Number(result.lastInsertRowid),
      offerId: offer.id, listingId: listing.id, holdingId: holding.id,
      productId: holding.product_id, buyerId: offer.buyer_id, sellerId: holding.user_id,
      quantity: 1,
      salePriceCents: offer.offer_price_cents, unitCostCents: holding.unit_cost_cents,
      profitCents: fee.profitCents, feeCents: fee.feeCents, netToSellerCents: fee.netToSellerCents,
      status: 'fulfilled', createdAt, autoDeclinedOfferIds,
    };
  })();
}

module.exports = {
  acceptOffer, ListingSellerMismatchError,
  OfferNotFoundError, OfferNotPendingError, ListingNotFoundError, ListingNotOpenError,
};
```

Notes:

- The sibling ids are selected before the update so the returned list contains only offers that were `pending` at the time of acceptance. Already-declined offers never appear.
- The `holding` lookup cannot return undefined while foreign keys are enforced, because `listings.holding_id` references `inventory_holdings(id)`.
- The listing-missing test turns `PRAGMA foreign_keys` off to delete the listing row, which exercises the `ListingNotFoundError` branch.

## Data Models

Existing tables, unchanged:

| Table | Columns used |
|---|---|
| `offers` | `id`, `listing_id`, `buyer_id`, `offer_price_cents`, `status` IN (`pending`, `accepted`, `declined`) |
| `listings` | `id`, `holding_id`, `status` IN (`open`, `sold`, `cancelled`) |
| `inventory_holdings` | `id`, `user_id`, `product_id`, `unit_cost_cents` |
| `sales` | `id`, `offer_id`, `sale_price_cents`, `unit_cost_cents`, `profit_cents`, `fee_cents`, `net_to_seller_cents`, `status` = `fulfilled`, `created_at` |

Sale_Record shape: `{ id, offerId, listingId, holdingId, productId, buyerId, sellerId, quantity: 1, salePriceCents, unitCostCents, profitCents, feeCents, netToSellerCents, status: 'fulfilled', createdAt, autoDeclinedOfferIds }`. `buyerId`, `sellerId`, `productId`, and `quantity` are derived and not stored.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Settlement matches the fee engine and conserves money

For any offer price in [1, 100000] and any integer fee rate in [0, 100], the returned Sale_Record and the stored Sale_Row have integer money fields, `netToSellerCents + feeCents` equals `salePriceCents`, and `profitCents`, `feeCents`, and `netToSellerCents` equal the values returned by `computeFee` called directly with the same inputs.

**Validates: Requirements 1.1, 2.1, 2.2, 2.4**

### Property 2: Accepting one offer settles the whole listing

For any number N of pending offers in [1, 8] on one listing (distinct buyers, prices in [1, 100000]) and any chosen offer among them, after `acceptOffer` exactly one offer is `accepted`, the listing is `sold`, the other N-1 offers are `declined`, `autoDeclinedOfferIds` has length N-1, and exactly one Sale_Row exists.

**Validates: Requirements 1.2, 1.3, 3.1, 3.2**

## Error Handling

| Condition | Error | Order |
|---|---|---|
| No offer row | `OfferNotFoundError` | 1 |
| Offer status not `pending` (includes double-accept and accept after decline) | `OfferNotPendingError` | 2 |
| No listing row | `ListingNotFoundError` | 3 |
| Holding `user_id` differs from `sellerUserId` | `ListingSellerMismatchError` | 4 |
| Listing status not `open` | `ListingNotOpenError` | 5 |
| `feeRatePercent` not an integer 0-100 | `InvalidFeeInputError` (from `computeFee`, unchanged) | 6 |
| Any database failure after the sale insert | The database error | 7 |

Any error thrown inside `db.transaction` rolls back all writes, so no partial settlement remains.

## Testing Strategy

Property-based testing applies to the fee computation and to the offer and listing state outcomes, which vary meaningfully with input. Guard errors, atomicity, and isolation are state-based and covered by example tests.

**Library:** `fast-check` (already a devDependency) with `node:test` and `node:assert/strict`. Each test uses a fresh `getDb(':memory:')`, `seed(db)`, `buyIntoInventory(db, 1, 'seller-1', 10)` (unit cost 1500), `createListing(db, holdingId, 'seller-1')`, and `createOffer(db, listingId, 'buyer-1', price)`. The default fee rate is 20. Errors are checked through `err.name`.

**Unit tests** (`server/test/sale.test.js`):

1. Happy path: offer 2000 gives profit 500, fee 100, net 1900; full return shape; Sale_Row matches; offer `accepted`; listing `sold`; values equal `computeFee` called directly.
2. Loss (offer 1000, fee 0, net 1000) and break-even (offer 1500, fee 0).
3. Double accept throws `OfferNotPendingError`; sales count stays 1.
4. Accept after `declineOffer` throws `OfferNotPendingError`; 0 sales; listing stays `open`.
5. Missing offer 9999 throws `OfferNotFoundError`.
6. Non-owner `someone-else` throws `ListingSellerMismatchError`; no sale; offer `pending`; listing `open`.
7. Buyer `buyer-1` acting as seller throws `ListingSellerMismatchError`.
8. Listing set to `cancelled` via SQL throws `ListingNotOpenError`; no sale.
9. Listing row deleted with `PRAGMA foreign_keys = OFF` (restored afterwards) throws `ListingNotFoundError`.
10. Auto-decline with 3 pending offers, accepting the middle one: `autoDeclinedOfferIds` is exactly the other two, both `declined` in the database; a previously declined offer is not in the list.
11. Isolation: two listings from one holding, each with a pending offer; accepting A leaves B `open` and its offer `pending`.
12. Atomicity with invalid rate: rates 150 and 12.5 throw `InvalidFeeInputError`; afterwards 0 sales, offer `pending`, listing `open`, siblings `pending`.
13. Atomicity with forced failure: a TEMP trigger `BEFORE UPDATE OF status ON listings WHEN NEW.status = 'sold'` raises `ABORT`; `acceptOffer` throws; afterwards 0 sales, offer `pending`, listing `open`, siblings `pending`. The trigger is dropped at the end.

**Property tests:** one test per property, `numRuns: 200`, fresh database per run, each tagged with a comment.

- `// Feature: accept-offer, Property 1: Settlement matches the fee engine and conserves money`
- `// Feature: accept-offer, Property 2: Accepting one offer settles the whole listing`
