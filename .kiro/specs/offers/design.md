# Design Document: Offers

## Overview

`server/src/models/offer.js` adds two operations to the Ball-In model layer: `createOffer` and `declineOffer`. It follows the conventions in `server/src/models/listing.js`: CommonJS, `'use strict'`, named error classes that set `this.name`, and `db.transaction(() => {...})()` around every read-then-write sequence.

Key decisions:

- **Price validation runs before any DB access.** `Number.isInteger(offerPriceCents) && offerPriceCents >= 1` rejects floats, strings, `null`, and `NaN` (`Number.isInteger` is false for all of them). This keeps money as integer cents (business rule 2).
- **Decline never touches the listing.** `declineOffer` only updates the `offers` row. The listing stays `open`, so further offers are accepted. This is the opt-in decline mechanic.
- **Multiple pending offers per listing are allowed**, and offers below the holding's unit cost are allowed. A below-cost offer will later produce a loss sale with a fee of 0 (business rule 4). That logic is out of scope here.
- **No schema change.** The existing `listings` and `offers` tables and their CHECK constraints are used as is.
- **Out of scope:** `acceptOffer`, the fee engine, and sales.

## Architecture

```mermaid
flowchart LR
    Caller --> createOffer
    Caller --> declineOffer
    createOffer -->|validate price| V{valid?}
    V -- no --> E1[InvalidOfferPriceError]
    V -- yes --> T1[transaction]
    T1 --> L[(listings)]
    T1 --> O[(offers)]
    declineOffer --> T2[transaction]
    T2 --> O
```

```mermaid
stateDiagram-v2
    [*] --> pending: createOffer
    pending --> declined: declineOffer
    pending --> accepted: acceptOffer (later task)
    declined --> [*]
    accepted --> [*]
```

## Components and Interfaces

Module: `server/src/models/offer.js`

```js
'use strict';

class InvalidOfferPriceError extends Error { constructor(msg) { super(msg); this.name = 'InvalidOfferPriceError'; } }
class ListingNotFoundError   extends Error { constructor(msg) { super(msg); this.name = 'ListingNotFoundError'; } }
class ListingNotOpenError    extends Error { constructor(msg) { super(msg); this.name = 'ListingNotOpenError'; } }
class OfferNotFoundError     extends Error { constructor(msg) { super(msg); this.name = 'OfferNotFoundError'; } }
class OfferNotPendingError   extends Error { constructor(msg) { super(msg); this.name = 'OfferNotPendingError'; } }

function createOffer(db, listingId, buyerUserId, offerPriceCents) {
  if (!Number.isInteger(offerPriceCents) || offerPriceCents < 1) {
    throw new InvalidOfferPriceError(`Offer price must be a positive integer number of cents`);
  }
  return db.transaction(() => {
    const listing = db.prepare('SELECT * FROM listings WHERE id = ?').get(listingId);
    if (!listing) throw new ListingNotFoundError(`Listing ${listingId} not found`);
    if (listing.status !== 'open') throw new ListingNotOpenError(`Listing ${listingId} is not open`);
    const createdAt = new Date().toISOString();
    const result = db.prepare(
      `INSERT INTO offers (listing_id, buyer_id, offer_price_cents, status, created_at)
       VALUES (?, ?, ?, 'pending', ?)`
    ).run(listingId, buyerUserId, offerPriceCents, createdAt);
    return { id: result.lastInsertRowid, listingId, buyerId: buyerUserId,
             offerPriceCents, status: 'pending', createdAt };
  })();
}

function declineOffer(db, offerId) {
  return db.transaction(() => {
    const offer = db.prepare('SELECT * FROM offers WHERE id = ?').get(offerId);
    if (!offer) throw new OfferNotFoundError(`Offer ${offerId} not found`);
    if (offer.status !== 'pending') throw new OfferNotPendingError(`Offer ${offerId} is not pending`);
    db.prepare("UPDATE offers SET status = 'declined' WHERE id = ?").run(offerId);
    return { id: offer.id, listingId: offer.listing_id, buyerId: offer.buyer_id,
             offerPriceCents: offer.offer_price_cents, status: 'declined',
             createdAt: offer.created_at };
  })();
}

module.exports = {
  createOffer, declineOffer,
  InvalidOfferPriceError, ListingNotFoundError, ListingNotOpenError,
  OfferNotFoundError, OfferNotPendingError,
};
```

Notes:

- `result.lastInsertRowid` is returned as is, matching `createListing`.
- `declineOffer` has no statement that references the `listings` table, which guarantees the listing is unchanged.

## Data Models

Existing tables, unchanged:

| Table | Columns used |
|---|---|
| `listings` | `id`, `status` IN (`open`, `sold`, `cancelled`) |
| `offers` | `id`, `listing_id`, `buyer_id`, `offer_price_cents` (>= 1), `status` IN (`pending`, `accepted`, `declined`), `created_at` |

Offer_Record shape (camelCase mapping of the row): `{ id, listingId, buyerId, offerPriceCents, status, createdAt }`.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Valid price round trip

For any integer `p` in [1, 1000000] and any open listing, `createOffer` succeeds, returns `offerPriceCents` equal to `p`, and the stored `offer_price_cents` equals `p` exactly.

**Validates: Requirements 1.1, 2.5**

### Property 2: Invalid price is rejected without writes

For any value that is not a positive integer (negative integers, 0, non-integer doubles, strings), `createOffer` throws `InvalidOfferPriceError` and the row count of the `offers` table is unchanged.

**Validates: Requirements 2.1, 2.3**

## Error Handling

| Condition | Error | Thrown from |
|---|---|---|
| Price not a positive integer | `InvalidOfferPriceError` | `createOffer`, before DB access |
| No listing row | `ListingNotFoundError` | `createOffer` |
| Listing status not `open` | `ListingNotOpenError` | `createOffer` |
| No offer row | `OfferNotFoundError` | `declineOffer` |
| Offer status not `pending` | `OfferNotPendingError` | `declineOffer` |

Errors thrown inside `db.transaction` roll back the transaction, so no partial writes remain. All errors extend `Error` and set `name` to the class name.

## Testing Strategy

Property-based testing applies to price validation and storage (pure input-to-output behavior over a large input space). The remaining behavior is state-based and covered by example tests.

**Library:** `fast-check` (already a devDependency) with `node:test` and `node:assert/strict`. Each test uses a fresh `getDb(':memory:')`, `seed(db)`, `buyIntoInventory(db, 1, 'demo-user', 10)`, and `createListing(db, holdingId, 'demo-user')` (asking price 1500).

**Unit tests** (`server/test/offer.test.js`):

1. `createOffer` happy path: shape, status `pending`, DB row matches.
2. Two buyers on one listing: two pending rows.
3. Offer of 800 on a 1500 holding is pending.
4. Invalid prices 0, -5, 12.5, `'1200'`, `null`, `NaN` throw `InvalidOfferPriceError` and write no row.
5. Missing listing throws `ListingNotFoundError`.
6. Listing set to `sold` via SQL throws `ListingNotOpenError` and writes no row.
7. `declineOffer` happy path: DB status and return value are `declined`.
8. `declineOffer` leaves the listing `open`, and a new offer can be created afterwards.
9. Missing offer throws `OfferNotFoundError`.
10. Already declined offer, and an offer set to `accepted` via SQL, throw `OfferNotPendingError`; the accepted offer stays `accepted`.
11. Declining one offer leaves other pending offers unchanged.

**Property tests:** one test per property, `numRuns: 200`, each tagged with a comment.

- `// Feature: offers, Property 1: Valid price round trip` using `fc.integer({ min: 1, max: 1000000 })`.
- `// Feature: offers, Property 2: Invalid price is rejected without writes` using `fc.oneof(fc.integer({ max: 0 }), fc.double({ noInteger: true, noNaN: true }), fc.string())`. Note that `fc.double({ noInteger: true })` excludes integer values; infinities are non-integers and are also rejected.
