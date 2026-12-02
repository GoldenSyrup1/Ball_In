# Implementation Plan: API Routes

## Overview

Test-driven implementation of the Ball-In HTTP API in `server/src/config.js`, `server/src/routes/api.js`, and `server/src/app.js` (CommonJS, `'use strict'`, JavaScript, Express). Tests are written first in `server/test/api.test.js` and must fail with `MODULE_NOT_FOUND` for `../src/app.js` before any implementation exists. Scope is limited to routes, app, and config. Model files, schema, frontend, and real authentication are out of scope. The test tasks are not marked optional because the TDD order is a stated requirement for this feature. The design has no Correctness Properties section, so there are no property test tasks.

## Tasks

- [x] 1. Set up dependencies and write failing tests
  - [x] 1.1 Install dependencies and add the start script
    - Run `npm install express` and `npm install --save-dev supertest` in `server`
    - Add `"start": "node src/app.js"` to the `scripts` in `server/package.json`
    - _Requirements: 1.4, 1.5_

  - [x] 1.2 Write the HTTP tests in `server/test/api.test.js` and confirm they fail
    - Use `node:test`, `node:assert/strict`, and `supertest`, with a fresh `getDb(':memory:')`, `seed(db)`, and `createApp(db)` per test; send identity with the `X-User-Id` header unless a test checks the body fallback
    - Test 1, end-to-end happy path: pool 30; seller-1 buys 10 (201, `unitCostCents` 1500); pool 40; list (201, `open`); buyer-1 offers 2000 (201, `pending`); seller-1 accepts (200, `feeCents` 100, `netToSellerCents` 1900, `profitCents` 500, `fulfilled`); pool 39; DB has 1 `sales` row, offer `accepted`, listing `sold`
    - Test 2, decline authorization: intruder gets 403 `ListingSellerMismatchError` with the offer still `pending`; the buyer declining gets 403; the seller gets 200, offer `declined`, listing still `open`
    - Test 3, accept ignores a body `{ feeRatePercent: 0 }`; `feeCents` stays 100
    - Test 4, error mapping: quantity 0 gives 400 `InvalidQuantityError`; missing identity gives 401 `MissingUserIdError`; path id `abc` gives 400 `InvalidIdError`; unknown product 999 on pool and on buy gives 404 `ProductNotFoundError`; unknown offer accept gives 404 `OfferNotFoundError`; double accept gives 409 `OfferNotPendingError`; offer on a sold listing gives 409 `ListingNotOpenError`; non-owner listing gives 403 `HoldingOwnershipError`; malformed JSON gives 400 `InvalidJsonError`; body `userId` and `sellerUserId` fallbacks work
    - Test 5, non-leaking 500: an app over a database closed with `db.close()` returns 500, `error: 'InternalError'`, message `Internal server error`
    - Run `node --test test/api.test.js` from `server` and confirm it fails with `MODULE_NOT_FOUND` for `../src/app.js`
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 3.1, 3.2, 3.3, 4.1, 4.2, 4.4, 5.1, 5.2, 6.1, 6.2, 6.3, 6.4, 7.1, 7.3, 7.4, 7.5, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 9.1, 9.2, 9.3, 9.4, 9.5, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 11.1, 11.2, 11.3_

- [x] 2. Implement the API
  - [x] 2.1 Create `server/src/config.js`
    - Export `{ FEE_RATE_PERCENT: 20 }`
    - _Requirements: 1.6_

  - [x] 2.2 Create `server/src/routes/api.js`
    - Define `InvalidIdError`, `MissingUserIdError`, and `ProductNotFoundError` with `this.name` set to the class name
    - Implement `parsePathId` and `getRequestUserId` (header, then `body.userId`, then extra body fields for the list route; guard against an undefined `req.body`); add the comment that the stub is not real authentication
    - Implement `createApiRouter(db)` with the six routes; check order is path id, identity, lookups, model call; product routes run the `products` existence lookup; the decline route runs the offer, listing, and holding join and throws `ListingSellerMismatchError` (imported from `../models/sale`) before `declineOffer`; accept passes `FEE_RATE_PERCENT` from config and ignores any body rate
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 3.1, 3.2, 3.3, 4.1, 4.2, 4.3, 5.1, 5.2, 6.1, 7.1, 7.2, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 9.1, 9.2, 9.6_

  - [x] 2.3 Create `server/src/app.js` with the error middleware
    - Implement `createApp(db)` with `express.json()`, the router mounted at `/`, and the error middleware last; export `{ createApp }`
    - Map `err.name` to status per the design table; map `entity.parse.failed` to 400 `InvalidJsonError`; send every other error, including `InvalidFeeInputError`, as 500 `{ error: 'InternalError', message: 'Internal server error' }` with `console.error` logging and a comment recording the `InvalidFeeInputError` decision
    - Add the `require.main === module` block: `getDb(process.env.DB_PATH || 'ball-in.db')`, `seed(db)`, listen on `process.env.PORT || 3000`
    - _Requirements: 1.1, 1.2, 1.3, 4.4, 6.2, 6.3, 6.4, 7.3, 7.4, 7.5, 8.8, 9.3, 9.4, 9.5, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9_

- [x] 3. Checkpoint - Run the full server test suite
  - [x] 3.1 Run all eight test files in `server/test`
    - Run `node --test test/db.test.js test/product.test.js test/inventory.test.js test/listing.test.js test/offer.test.js test/feeEngine.test.js test/sale.test.js test/api.test.js` from `server`
    - All tests must pass. Ask the user if questions arise.
    - _Requirements: 11.1, 11.2, 11.3_

- [x] 4. Commit
  - [x] 4.1 Commit only the API files
    - Stage `server/package.json`, `server/package-lock.json`, `server/src/config.js`, `server/src/app.js`, `server/src/routes/api.js`, and `server/test/api.test.js` by name
    - Commit with the message `feat: HTTP API routes with seller-checked decline`
    - _Requirements: 1.5_

## Notes

- Money is integer cents everywhere. Routes pass money values through and never compute them.
- Identity is a demo stub (`X-User-Id` header or body field), not real authentication.
- `InvalidFeeInputError` maps to a generic 500 because the fee rate comes from server config.
- Each task references specific requirements for traceability.
- Tasks 1.1 and 1.2 both need installed packages and `package.json`; tasks 2.2 and 2.3 are separate files but 2.3 imports 2.2, so they run in separate waves.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["2.1"] },
    { "id": 3, "tasks": ["2.2"] },
    { "id": 4, "tasks": ["2.3"] },
    { "id": 5, "tasks": ["3.1"] },
    { "id": 6, "tasks": ["4.1"] }
  ]
}
```
