# Implementation Plan: Accept Offer

## Overview

Test-driven implementation of `acceptOffer` in `server/src/models/sale.js` (CommonJS, `'use strict'`, JavaScript). Tests are written first in `server/test/sale.test.js` and must fail with `MODULE_NOT_FOUND` before any implementation exists. Scope is limited to `acceptOffer`. HTTP routes and schema changes are out of scope. The test tasks are not marked optional because the TDD order is a stated requirement for this feature.

## Tasks

- [x] 1. Write failing tests first
  - [x] 1.1 Write example tests in `server/test/sale.test.js`
    - Use `node:test` and `node:assert/strict`, with a fresh `getDb(':memory:')`, `seed(db)`, `buyIntoInventory(db, 1, 'seller-1', 10)` (unit cost 1500), `createListing(db, holdingId, 'seller-1')`, and `createOffer(db, listingId, 'buyer-1', price)` per test; default fee rate 20; check errors via `err.name`
    - Cover the 13 example cases from the design: happy path (offer 2000, profit 500, fee 100, net 1900, full return shape, DB rows, equality with `computeFee`), loss and break-even, double accept, accept after decline, missing offer 9999, non-owner, buyer as seller, listing `cancelled` via SQL, missing listing (`PRAGMA foreign_keys = OFF`, delete the row, restore the pragma), auto-decline of siblings, isolation between two listings, atomicity with rates 150 and 12.5, atomicity with a TEMP trigger forcing failure on `UPDATE OF status ON listings WHEN NEW.status = 'sold'` (drop the trigger afterwards)
    - Require `../src/models/sale` for `acceptOffer`, `ListingSellerMismatchError`, and the four re-exported errors
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 2.1, 2.2, 2.3, 2.5, 3.1, 3.2, 3.3, 3.4, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 5.2, 5.3, 6.1, 6.2, 6.3_

  - [x] 1.2 Write property tests in `server/test/sale.test.js`
    - **Property 1: Settlement matches the fee engine and conserves money**, using offer price `fc.integer({ min: 1, max: 100000 })` and rate `fc.integer({ min: 0, max: 100 })`, `numRuns: 200`, tagged `// Feature: accept-offer, Property 1: Settlement matches the fee engine and conserves money`
    - **Property 2: Accepting one offer settles the whole listing**, using N in [1, 8] pending offers with distinct buyers, prices in [1, 100000], and a chosen index, `numRuns: 200`, tagged `// Feature: accept-offer, Property 2: Accepting one offer settles the whole listing`
    - Each property run uses a fresh in-memory database
    - **Validates: Requirements 1.1, 1.2, 1.3, 2.1, 2.2, 2.4, 3.1, 3.2**

  - [x] 1.3 Run `sale.test.js` and confirm it fails with `MODULE_NOT_FOUND`
    - Run `node --test test/sale.test.js` from `server`
    - Confirm the failure is caused by the missing `server/src/models/sale.js`
    - _Requirements: 6.1_

- [x] 2. Implement the sale module
  - [x] 2.1 Implement `ListingSellerMismatchError` and `acceptOffer` in `server/src/models/sale.js`
    - Import the four existing errors from `./offer.js` and re-export them without redefining; import `computeFee` from `../services/feeEngine`
    - Define only `ListingSellerMismatchError` extending `Error` with `this.name` set to the class name
    - Inside one `db.transaction(...)()`: fetch offer, check pending, fetch listing and holding, check seller ownership, check listing open, call `computeFee` with the caller's `feeRatePercent`, insert the `sales` row, set the offer `accepted`, set the listing `sold`, collect ids of other pending offers in ascending order and set them `declined`
    - Return the Sale_Record with `id` as a Number and `quantity` 1; export `acceptOffer`, `ListingSellerMismatchError`, and the four re-exported errors
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 2.1, 2.2, 2.3, 2.4, 2.5, 3.1, 3.2, 3.3, 3.4, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 5.1, 5.2, 5.3, 6.1, 6.2, 6.3, 6.4_

- [x] 3. Checkpoint - Run the full server test suite
  - [x] 3.1 Run all test files in `server/test` (db, product, inventory, listing, offer, feeEngine, sale)
    - Run `node --test test/db.test.js test/product.test.js test/inventory.test.js test/listing.test.js test/offer.test.js test/feeEngine.test.js test/sale.test.js` from `server`
    - All tests must pass. Ask the user if questions arise.
    - _Requirements: 1.1, 2.1, 3.1, 4.1, 5.1_

- [x] 4. Commit
  - [x] 4.1 Commit only the two new files
    - Stage `server/src/models/sale.js` and `server/test/sale.test.js` by name
    - Commit with the message `feat: accept offer into a fee-settled sale`
    - _Requirements: 6.1_

## Notes

- Money is integer cents everywhere. Status values must match the schema enums (`pending`, `accepted`, `declined` for offers; `open`, `sold`, `cancelled` for listings; `fulfilled` for sales).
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
    { "id": 4, "tasks": ["3.1"] },
    { "id": 5, "tasks": ["4.1"] }
  ]
}
```
