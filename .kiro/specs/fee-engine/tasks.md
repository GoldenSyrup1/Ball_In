# Implementation Plan: Fee Engine

## Overview

Build `server/src/services/feeEngine.js` test-first: write failing unit and property tests in `server/test/feeEngine.test.js` against a module that does not exist yet (confirm `MODULE_NOT_FOUND`), then implement `computeFee` and `InvalidFeeInputError` to make every test pass, then run the full server test suite, then commit only the two new files.

## Tasks

- [x] 1. Write failing tests for the fee engine
  - Create `server/test/feeEngine.test.js` using `node:test` and `node:assert/strict`, requiring `../src/services/feeEngine.js` (which does not exist yet)
  - [x] 1.1 Write unit tests for valid fee calculations
    - Clean round number: sale 1500, cost 1000, rate 20 -> profit 500, fee 100, net 1400
    - Rounding cases: sale 1033/cost 1000/rate 15 -> fee 5, net 1028; profit 50/rate 1 -> fee 1 (half-up); profit 10/rate 15 -> fee 2 (half-up)
    - Break-even: sale 1000, cost 1000, rate 20 -> profit 0, fee 0, net 1000
    - Loss: sale 800, cost 1000, rate 20 -> profit -200, fee 0, net 800; loss with rate 100 -> fee 0
    - Rate boundaries: rate 0 on a profitable sale -> fee 0; rate 100 on a profitable sale -> fee equals profit, net equals unit cost
    - Result fields are integers (`Number.isInteger`) and `Object.is(feeCents, -0)` is false
    - _Requirements: 2.1, 2.2, 3.1, 3.2, 3.3, 3.4, 3.5, 4.1, 4.2, 4.3, 4.4, 4.5_
  - [x] 1.2 Write unit tests for invalid input handling
    - Each case throws and `err.name === 'InvalidFeeInputError'`: salePriceCents 1500.5, '1500', null, NaN; unitCostCents 999.9, undefined; feeRatePercent -1, 100.01, NaN, Infinity, '20', undefined; calling `computeFee()` and `computeFee(null)`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.7_
  - [x]* 1.3 Write property tests for correctness properties
    - Use `fast-check`, `numRuns: 200`, integers for `salePriceCents`/`unitCostCents` in `[0, 10000000]` and `feeRatePercent` in `[0, 100]` (integer-rate generator only)
    - **Property 1: Fee is never negative** — tag `// Feature: fee-engine, Property 1: Fee is never negative` — _Requirements: 3.1, 3.2, 4.3, 4.4_
    - **Property 2: Fee never exceeds profit** — tag `// Feature: fee-engine, Property 2: Fee never exceeds profit` — _Requirements: 3.1, 3.2_
    - **Property 3: Net, fee, and profit are consistent integers** — tag `// Feature: fee-engine, Property 3: Net, fee, and profit are consistent integers` — _Requirements: 2.1, 2.2, 4.1, 4.2, 4.3_
    - **Property 4: Loss or break-even sales never incur a fee** — tag `// Feature: fee-engine, Property 4: Loss or break-even sales never incur a fee` — _Requirements: 3.1, 4.5_
    - **Property 5: Fee is monotone non-decreasing in the fee rate** — tag `// Feature: fee-engine, Property 5: Fee is monotone non-decreasing in the fee rate` — _Requirements: 3.2, 3.6_
    - **Property 6: Invalid input always throws a named error** — tag `// Feature: fee-engine, Property 6: Invalid input always throws a named error` — _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.7_
  - [x] 1.4 Confirm all tests fail with MODULE_NOT_FOUND
    - Run `node --test test/feeEngine.test.js` from `server/` and confirm the failure is due to the missing module, not a test-syntax error
    - _Requirements: 5.3_

- [x] 2. Implement the fee engine module
  - [x] 2.1 Create `server/src/services/feeEngine.js`
    - Create the `server/src/services/` directory
    - `'use strict'` CommonJS module
    - Implement `InvalidFeeInputError` extending `Error` with `name = 'InvalidFeeInputError'`
    - Implement `computeFee` with validation (object check, integer checks, integer/range check for the rate) performed before any arithmetic, then `profitCents`, `feeCents` (0 on profit <= 0, else `Math.round(profitCents * feeRatePercent / 100)`), `netToSellerCents`
    - Export `{ computeFee, InvalidFeeInputError }`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 2.1, 2.2, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 4.1, 4.2, 4.3, 4.4, 4.5, 5.1, 5.2, 5.3_

- [x] 3. Run the full server test suite and fix failures
  - Run every test file in `server/test`: `db.test.js`, `product.test.js`, `inventory.test.js`, `listing.test.js`, `offer.test.js`, `feeEngine.test.js`
  - Fix any failing test in `feeEngine.test.js` or the new module until all tests across all six files pass
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 2.1, 2.2, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 4.1, 4.2, 4.3, 4.4, 4.5, 5.1, 5.2, 5.3_

- [x] 4. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 5. Commit the fee engine
  - Stage only `server/src/services/feeEngine.js` and `server/test/feeEngine.test.js`
  - Commit with message `feat: profit-contingent fee engine, 0% on loss`
  - _Requirements: 5.3_

## Notes

- Tasks marked with `*` are optional and can be skipped for faster MVP; however, Task 3 requires the project's test suite (including whatever property tests exist) to pass, so if `1.3` is skipped the implementation must still satisfy Requirements 1-5 via the unit tests in `1.1`/`1.2`.
- `computeFee` is a pure function: no database, file, or environment access, and `feeRatePercent` is always caller-supplied (Requirement 5).
- This spec is scoped to the fee calculation only; `acceptOffer` and the sale flow that will call `computeFee` are out of scope (Task 7, tracked elsewhere).

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3"] },
    { "id": 3, "tasks": ["1.4"] },
    { "id": 4, "tasks": ["2.1"] }
  ]
}
```
