# Implementation Plan: Offers

## Overview

Test-driven implementation of `createOffer` and `declineOffer` in `server/src/models/offer.js` (CommonJS, `'use strict'`, JavaScript). Tests are written first in `server/test/offer.test.js` and must fail with `MODULE_NOT_FOUND` before any implementation exists. Scope is limited to creating and declining offers. `acceptOffer`, the fee engine, and sales are later tasks. The test tasks are not marked optional because the TDD order is a stated requirement for this feature.

## Tasks

- [x] 1. Write failing tests first
  - [x] 1.1 Write example tests in `server/test/offer.test.js`
    - Use `node:test` and `node:assert/strict`, with a fresh `getDb(':memory:')`, `seed(db)`, `buyIntoInventory(db, 1, 'demo-user', 10)`, and `createListing(db, holdingId, 'demo-user')` per test (asking price 1500)
    - Cover the 11 example cases from the design: happy path, multiple offers, below-cost offer, invalid prices (0, -5, 12.5, '1200', null, NaN) with no row written, missing listing, non-open listing with no row written, decline happy path, decline leaves listing `open` and allows a new offer, missing offer, non-pending offers (declined and SQL-set `accepted`), other pending offers unchanged
    - Require `../src/models/offer` for `createOffer`, `declineOffer`, and the five error classes
    - _Requirements: 1.1, 1.2, 1.4, 1.5, 2.1, 2.3, 2.4, 3.1, 3.2, 3.3, 4.1, 4.2, 4.3, 4.4, 4.5, 5.1, 5.2, 5.3, 6.1, 6.2_

  - [x] 1.2 Write property tests in `server/test/offer.test.js`
    - **Property 1: Valid price round trip**, using `fc.integer({ min: 1, max: 1000000 })`, `numRuns: 200`, tagged `// Feature: offers, Property 1: Valid price round trip`
    - **Property 2: Invalid price is rejected without writes**, using `fc.oneof` of `fc.integer({ max: 0 })`, `fc.double({ noInteger: true, noNaN: true })`, and `fc.string()`, `numRuns: 200`, tagged `// Feature: offers, Property 2: Invalid price is rejected without writes`
    - Each property run uses a fresh in-memory database and listing
    - **Validates: Requirements 1.1, 2.1, 2.3, 2.5**

  - [x] 1.3 Run `offer.test.js` and confirm it fails with `MODULE_NOT_FOUND`
    - Run `node --test test/offer.test.js` from `server`
    - Confirm the failure is caused by the missing `server/src/models/offer.js`
    - _Requirements: 6.1, 6.3_

- [x] 2. Implement the offer module
  - [x] 2.1 Implement error classes and `createOffer` in `server/src/models/offer.js`
    - Define the five error classes extending `Error` with `this.name` set to the class name
    - Validate `Number.isInteger(offerPriceCents) && offerPriceCents >= 1` before any DB access
    - Inside one `db.transaction(...)()`: fetch the listing, throw `ListingNotFoundError` or `ListingNotOpenError`, insert a `pending` offer with an ISO `created_at`, and return the Offer_Record
    - Export `createOffer` and the five errors
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 2.1, 2.2, 2.3, 2.4, 2.5, 3.1, 3.2, 3.3, 6.1, 6.2, 6.3_

  - [x] 2.2 Implement `declineOffer` in `server/src/models/offer.js`
    - Inside one transaction: fetch the offer, throw `OfferNotFoundError` if missing, throw `OfferNotPendingError` if status is not `pending`
    - Run `UPDATE offers SET status = 'declined' WHERE id = ?` and do not reference the `listings` table
    - Return the updated Offer_Record with status `declined`, and add `declineOffer` to the exports
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 5.1, 5.2, 5.3, 6.3_

- [x] 3. Checkpoint - Run the full server test suite
  - [x] 3.1 Run all test files in `server/test` (db, product, inventory, listing, offer)
    - Run `node --test test/db.test.js test/product.test.js test/inventory.test.js test/listing.test.js test/offer.test.js` from `server`
    - All tests must pass. Ask the user if questions arise.
    - _Requirements: 1.1, 2.1, 3.1, 4.1, 5.1_

- [x] 4. Commit
  - [x] 4.1 Commit only the two new files
    - Stage `server/src/models/offer.js` and `server/test/offer.test.js` by name
    - Commit with the message `feat: create and decline offers`
    - _Requirements: 6.1_

## Notes

- Money is integer cents everywhere. Status values must match the schema enums (`pending`, `accepted`, `declined` for offers; `open`, `sold`, `cancelled` for listings).
- Each task references specific requirements for traceability.
- Tests 1.1 and 1.2 share one file, so they run in separate waves.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3"] },
    { "id": 3, "tasks": ["2.1"] },
    { "id": 4, "tasks": ["2.2"] },
    { "id": 5, "tasks": ["3.1"] },
    { "id": 6, "tasks": ["4.1"] }
  ]
}
```
