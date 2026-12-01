# Design Document: Fee Engine

## Overview

The fee engine is a single pure CommonJS module, `server/src/services/feeEngine.js`, that computes the platform fee, the seller's net payout, and the profit for one settled sale. It takes integer cent amounts and a caller-supplied fee rate percentage, validates them, and returns a result derived purely from its arguments. It performs no I/O, holds no state, and depends on no external configuration source; `feeRatePercent` is passed in by the caller on every call.

This module implements the fee formula defined in the Ball-In business rules (profit-contingent fee, 0% on loss or break-even, half-up rounding, integer cents everywhere) as a reusable building block for the later sale/offer-acceptance flow (out of scope here).

## Architecture

A single module with two exports:

```mermaid
flowchart LR
    A[computeFee(args)] --> B{Validate args}
    B -- invalid --> C[throw InvalidFeeInputError]
    B -- valid --> D[profitCents = salePriceCents - unitCostCents]
    D --> E{profitCents <= 0?}
    E -- yes --> F[feeCents = 0]
    E -- no --> G[feeCents = Math.round(profitCents * feeRatePercent / 100)]
    F --> H[netToSellerCents = salePriceCents - feeCents]
    G --> H
    H --> I["return { feeCents, netToSellerCents, profitCents }"]
```

There is no internal state and no asynchronous behavior; `computeFee` is a synchronous pure function.

## Components and Interfaces

### `InvalidFeeInputError`

```js
class InvalidFeeInputError extends Error {
  constructor(message) {
    super(message);
    this.name = 'InvalidFeeInputError';
  }
}
```

### `computeFee(input)`

**Signature:** `computeFee({ salePriceCents, unitCostCents, feeRatePercent }) -> { feeCents, netToSellerCents, profitCents }`

**Validation order** (fails fast, before any arithmetic):
1. `input` must be a non-null object (`typeof input === 'object' && input !== null`), otherwise throw `InvalidFeeInputError('computeFee requires an options object')`.
2. `Number.isInteger(input.salePriceCents)`, otherwise throw `InvalidFeeInputError` naming `salePriceCents`.
3. `Number.isInteger(input.unitCostCents)`, otherwise throw `InvalidFeeInputError` naming `unitCostCents`.
4. `Number.isInteger(input.feeRatePercent)` and `0 <= input.feeRatePercent <= 100`, otherwise throw `InvalidFeeInputError` naming `feeRatePercent`.

**Computation** (only reached once all validation passes):
1. `profitCents = salePriceCents - unitCostCents`
2. `feeCents = profitCents <= 0 ? 0 : Math.round(profitCents * feeRatePercent / 100)`
3. `netToSellerCents = salePriceCents - feeCents`
4. Return `{ feeCents, netToSellerCents, profitCents }`

**Note on `-0`:** `profitCents <= 0` branch assigns the literal `0`, never a derived value, so `feeCents` is never `-0` in that branch. In the other branch, `profitCents > 0` and `feeRatePercent >= 0`, so `profitCents * feeRatePercent / 100 >= 0`, and `Math.round` of a non-negative number is never `-0` except `Math.round(-0)` itself which cannot occur here since the input to round is `>= 0` and not `-0` (it's `0` only when `feeRatePercent === 0`, and `Math.round(0)` is `0`, not `-0`).

## Data Models

No persisted data model. The function operates on a plain input object and returns a plain output object.

**Input shape:**

| Field | Type | Constraint |
|---|---|---|
| `salePriceCents` | integer | any integer (`Number.isInteger`), including 0 or negative |
| `unitCostCents` | integer | any integer (`Number.isInteger`), including 0 or negative |
| `feeRatePercent` | integer | `Number.isInteger`, `0 <= feeRatePercent <= 100` |

**Output shape:**

| Field | Type | Meaning |
|---|---|---|
| `feeCents` | integer, `>= 0`, never `-0` | platform fee |
| `netToSellerCents` | integer | `salePriceCents - feeCents` |
| `profitCents` | integer | `salePriceCents - unitCostCents`, may be negative |

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system—essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Fee is never negative

For all valid `salePriceCents`, `unitCostCents`, and `feeRatePercent`, the `feeCents` returned by `computeFee` is greater than or equal to 0, and `Object.is(feeCents, -0)` is false.

**Validates: Requirements 3.1, 3.2, 4.3, 4.4**

### Property 2: Fee never exceeds profit

For all valid `salePriceCents`, `unitCostCents`, and `feeRatePercent`, the `feeCents` returned by `computeFee` is less than or equal to `max(profitCents, 0)`, where `profitCents = salePriceCents - unitCostCents`.

**Validates: Requirements 3.1, 3.2**

### Property 3: Net, fee, and profit are consistent integers

For all valid `salePriceCents`, `unitCostCents`, and `feeRatePercent`, `computeFee` returns `profitCents` equal to `salePriceCents - unitCostCents`, returns `netToSellerCents` equal to `salePriceCents - feeCents`, and all three returned fields (`feeCents`, `netToSellerCents`, `profitCents`) satisfy `Number.isInteger`.

**Validates: Requirements 2.1, 2.2, 4.1, 4.2, 4.3**

### Property 4: Loss or break-even sales never incur a fee

For all valid `salePriceCents`, `unitCostCents`, and `feeRatePercent`, whenever `salePriceCents <= unitCostCents`, `computeFee` returns `feeCents` equal to 0 and `netToSellerCents` equal to `salePriceCents`.

**Validates: Requirements 3.1, 4.5**

### Property 5: Fee is monotone non-decreasing in the fee rate

For all valid `salePriceCents` and `unitCostCents`, and for any two fee rates `r1 <= r2` each in `[0, 100]`, `computeFee({ salePriceCents, unitCostCents, feeRatePercent: r1 }).feeCents` is less than or equal to `computeFee({ salePriceCents, unitCostCents, feeRatePercent: r2 }).feeCents`.

**Validates: Requirements 3.2, 3.6**

### Property 6: Invalid input always throws a named error

For any input that is not a non-null object, or has a non-integer `salePriceCents`, a non-integer `unitCostCents`, a non-integer `feeRatePercent`, or a `feeRatePercent` outside `[0, 100]`, calling `computeFee` throws an error that is an instance of `InvalidFeeInputError` with `name === 'InvalidFeeInputError'`.

**Validates: Requirements 1.1, 1.2, 1.3, 1.4, 1.5, 1.7**

## Error Handling

- All invalid-input cases throw synchronously before any arithmetic runs (Requirement 1.6), so a thrown `InvalidFeeInputError` is never accompanied by a partially computed or side-effected result.
- Error messages name the offending field (`salePriceCents`, `unitCostCents`, or `feeRatePercent`) to aid debugging by callers, but callers should match on `err.name === 'InvalidFeeInputError'` or `err instanceof InvalidFeeInputError` rather than parsing the message.
- There are no recoverable runtime errors other than input validation; the function has no I/O that can fail.

## Testing Strategy

**Property-based testing is appropriate here**: `computeFee` is a pure function over a well-defined numeric input space, with universal arithmetic and boundary properties (loss rule, monotonicity, rounding, non-negativity) that hold across the whole space. The library used is `fast-check` (already a devDependency per `server/package.json`).

**Unit tests** (`server/test/feeEngine.test.js`, using `node:test` and `node:assert/strict`) cover concrete examples and edge cases that are impractical to hit by random generation alone:
- Clean round-number fee calculation.
- Fee requiring rounding, including explicit half-up cases (profit 50 rate 1 -> fee 1; profit 10 rate 15 -> fee 2).
- Break-even sale (fee 0).
- Loss sale, including a loss with rate 100 still producing fee 0.
- Rate boundaries 0 and 100 on a profitable sale.
- Each invalid-input case listed in the requirements, asserting `err.name === 'InvalidFeeInputError'`.
- Result fields are integers and `feeCents` is never `-0`.

**Property tests** (same file) use `fast-check` with a minimum of 100 iterations (`numRuns: 200` per the task instructions) per property, generating:
- `salePriceCents`, `unitCostCents` as integers in `[0, 10000000]` (`fc.integer({ min: 0, max: 10000000 })`).
- `feeRatePercent` as an integer in `[0, 100]` (`fc.integer({ min: 0, max: 100 })`); the property tests use integer rates only.

Each property test is tagged with a comment referencing the design property it validates, in the form:

```js
// Feature: fee-engine, Property 1: Fee is never negative
```

Property-to-test mapping:
- Property 1 -> fee never negative, never `-0`.
- Property 2 -> fee never exceeds `max(profitCents, 0)`.
- Property 3 -> `netToSellerCents + feeCents === salePriceCents`, `profitCents === salePriceCents - unitCostCents`, all integers.
- Property 4 -> `salePriceCents <= unitCostCents` implies `feeCents === 0` and `netToSellerCents === salePriceCents`.
- Property 5 -> fee is monotone non-decreasing as the fee rate increases, prices held fixed.
- Property 6 -> generated invalid inputs (non-integer prices, out-of-range or non-integer rates, non-object arguments) always throw `InvalidFeeInputError`.

Unit tests and property tests are complementary: unit tests pin down specific rounding and boundary examples that are hard to hit by chance (e.g. exact half-up ties), while property tests sweep the full input space to catch logic errors that specific examples would miss.
