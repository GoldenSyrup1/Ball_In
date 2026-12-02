# Implementation Plan: Frontend

## Overview

Test-driven implementation of the Ball-In demo frontend. The server side is three read-only GET routes in `server/src/routes/api.js`, an `InvalidQueryError` mapping and a static mount in `server/src/app.js`, with tests in `server/test/api.test.js`. The browser side is `server/public/index.html`, `server/public/style.css`, and `server/public/app.js` (vanilla JavaScript, no framework, no build step, no external assets). The HTTP tests are written first and must fail with 404 responses, not syntax errors, before any implementation exists. A temporary Playwright smoke test, run through `npx` from the OS temp directory, checks the UI end to end. Nothing from the smoke test is committed and `package.json` is not changed. Scope excludes schema and model changes, real authentication, and frontend unit tests. The test tasks are not marked optional because the TDD order and the smoke test are stated requirements. The design has no Correctness Properties section, so there are no property test tasks.

## Tasks

- [x] 1. Write failing tests
  - [x] 1.1 Add failing tests for the GET routes and the static root to `server/test/api.test.js`
    - Keep the existing tests unchanged; use the same `node:test`, `node:assert/strict`, `supertest`, and fresh `getDb(':memory:')`, `seed(db)`, `createApp(db)` per test
    - `GET /holdings`: returns only the caller's holdings ordered by `id`; a holding with quantity 0 is excluded; no identity gives 401 `MissingUserIdError`
    - `GET /listings`: default returns only open listings; `?status=sold` returns the listing after an accepted sale; `?status=cancelled` returns an empty array; `?status=bogus` gives 400 `InvalidQueryError`; `sellerId` equals the holder; no identity needed
    - `GET /offers`: with pending, declined, and accepted offers present, `role=seller` returns only the seller's pending offers including `unitCostCents`; `role=buyer` returns only the buyer's pending offers; a missing or invalid `role` gives 400 `InvalidQueryError`; no identity gives 401 `MissingUserIdError`; an invalid `role` with no identity gives 400
    - `GET /`: status 200, `text/html` content type, body contains `Ball-In Demo`
    - Run `node --test test/api.test.js` from `server` and confirm the new tests fail with 404 or status mismatches, and that no failure is a syntax or `MODULE_NOT_FOUND` error
    - _Requirements: 19.1, 19.2, 19.3, 19.4, 19.5, 19.6_

- [x] 2. Implement the routes, the static mount, and the UI
  - [x] 2.1 Add the three GET routes and `InvalidQueryError`
    - In `server/src/routes/api.js` define `InvalidQueryError` with `this.name` set to the class name and add it to the exports
    - Add `GET /holdings`, `GET /listings`, and `GET /offers` per the design, using parameterized SQL, camelCase response mapping, and `ORDER BY id ASC`
    - Check order for `GET /offers`: query validation first, then identity
    - In `server/src/app.js` add `InvalidQueryError: 400` to `STATUS_BY_NAME`
    - Make no other change to `app.js` in this task
    - _Requirements: 1.1, 1.2, 1.3, 2.1, 2.2, 2.3, 2.4, 2.5, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 4.1, 4.2, 4.3_

  - [x] 2.2 Add the static mount in `server/src/app.js`
    - Add `const path = require('path');` and `app.use(express.static(path.join(__dirname, '../public')));` before the API router mount
    - _Requirements: 5.1, 5.2_

  - [x] 2.3 Create `server/public/index.html`, `server/public/style.css`, and `server/public/app.js`
    - `index.html`: title `Ball-In Demo`, relative links to `style.css` and `app.js`, no external assets, the User_Picker with `seller-1`, `buyer-1`, `buyer-2`, a label stating it is a demo identity switcher and not a login, `<div id="message" role="alert">`, and the sections Pool, Buy into inventory, My holdings, Open listings, Offers on my listings, My pending offers, and the Sale card
    - `app.js`: IIFE with `'use strict'`; constant product id 1; `api(method, path, body)` that sends JSON and `X-User-Id`, throws `error: message` from the Error_Body on non-2xx, and converts network and non-JSON failures into thrown errors; `formatCents` using `Math.trunc`, `%`, and `padStart`, handling negatives; `parseDollarsToCents` using a regex and digit-string concatenation, returning null for empty, negative, more than 2 decimals, or non-numeric text; `refresh()` for pool, holdings, open listings, seller offers, and buyer offers; render functions using `textContent` and `createElement` only; `act(button, fn)` that disables the button, runs the action, shows or clears the error, refreshes, and re-enables the button
    - Sections and behavior: buy shows unit cost and total cost from the response; List this on each holding; offer controls hidden on the selected user's own listings; seller offers show buyer, offer price, unit cost, a `below cost` badge when offer is at or below cost, Accept and Decline; buyer offers are display only; the Sale card shows sale price, unit cost, profit, fee, net, and the auto-declined count, with the fee highlighted as `$0.00` and the label `No fee: sold at a loss` or `No fee: no profit` when profit is 0 or less; changing the user clears the Sale card and refreshes; the page refreshes on load and after every action, including failed ones
    - `style.css`: layout, `.badge-below-cost`, `.fee-highlight`, `#message`, `button:disabled`; no external fonts or images
    - Confirm by search that `app.js` contains no `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `parseFloat`, `toFixed`, or `* 100`
    - _Requirements: 5.3, 6.1, 6.2, 6.3, 6.4, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 8.1, 9.1, 9.2, 9.3, 9.4, 10.1, 10.2, 10.3, 11.1, 11.2, 11.3, 11.4, 12.1, 12.2, 12.3, 12.4, 12.5, 13.1, 13.2, 14.1, 14.2, 14.3, 14.4, 14.5, 15.1, 15.2, 15.3, 15.4, 16.1, 16.2, 16.3, 16.4, 16.5, 17.1, 17.2, 18.1, 18.2_

- [x] 3. Verify
  - [x] 3.1 Checkpoint: run all eight backend test files by name
    - Run `node --test test/db.test.js test/product.test.js test/inventory.test.js test/listing.test.js test/offer.test.js test/feeEngine.test.js test/sale.test.js test/api.test.js` from `server`
    - All tests must pass. Ask the user if questions arise.
    - _Requirements: 19.1, 19.2, 19.3, 19.4, 19.5, 19.6_

  - [x] 3.2 Run the Playwright smoke test (temporary, not committed)
    - Write the script to the OS temp directory and save screenshots to a temp folder, both outside the repo; run through `npx` without changing `server/package.json`; run `npx playwright install chromium` if Chromium is missing
    - Start the server with `DB_PATH=:memory:` and `PORT=3999`; capture browser console errors
    - Step 1: load the page; pool shows 30
    - Step 2: as seller-1 buy 10; unit cost `$15.00`, total `$150.00`, pool 40, holding shown
    - Step 3: list one unit; the listing appears in Open listings; holding quantity 9; pool 39
    - Step 4: switch to buyer-1, offer `$20.00`; it appears under buyer-1's pending offers
    - Step 5: switch to seller-1 and accept; the Sale card shows sale `$20.00`, fee `$1.00`, net `$19.00`
    - Step 6: loss case: list another unit; buyer-2 offers `$10.00`; seller-1 sees the `below cost` badge; accept; the fee shows highlighted `$0.00` with `No fee: sold at a loss`, net `$10.00`
    - Step 7: error case: buy quantity 0; an inline `InvalidQuantityError` message appears in the alert area
    - Step 8: decline: buyer-1 offers on a new listing; seller-1 declines; the offer disappears and the listing stays open
    - Report each step with what was clicked, the exact rendered text checked, pass or fail, and the screenshot paths; report console errors; stop the server afterwards; confirm `git status` shows no smoke-test files in the repo
    - _Requirements: 20.1, 20.2, 20.3, 20.4, 20.5_

- [x] 4. Commit
  - [x] 4.1 Commit only the frontend files
    - Stage `server/public/index.html`, `server/public/app.js`, `server/public/style.css`, `server/src/app.js`, `server/src/routes/api.js`, and `server/test/api.test.js` by name
    - Commit with the message `feat: demo frontend with read routes for holdings, listings, offers`
    - _Requirements: 5.1, 19.1_

## Notes

- Money is integer cents everywhere. The browser formats cents with integer operations and parses dollar text by digit-string concatenation.
- Identity is a demo switcher built on the `X-User-Id` stub, not authentication.
- The new GET routes are plain SELECTs. They add no business logic.
- API data is rendered with `textContent` or `createElement`, never `innerHTML`.
- Tasks 2.1 and 2.2 both edit `server/src/app.js`, so they run in separate waves. Task 2.3 only touches `server/public/` and runs beside 2.2.
- Each task references specific requirements for traceability.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["2.1"] },
    { "id": 2, "tasks": ["2.2", "2.3"] },
    { "id": 3, "tasks": ["3.1"] },
    { "id": 4, "tasks": ["3.2"] },
    { "id": 5, "tasks": ["4.1"] }
  ]
}
```
