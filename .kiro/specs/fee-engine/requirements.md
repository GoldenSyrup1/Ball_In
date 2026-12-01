# Requirements Document

## Introduction

The fee engine is a pure function that computes the platform fee, the seller's net payout, and the profit for a single settled sale in the Ball-In bulk-buy marketplace demo. The fee is profit-contingent: the platform charges a percentage of the seller's profit and charges nothing on a break-even or losing sale. All money values are integer cents. The fee rate is supplied by the caller. The module lives at `server/src/services/feeEngine.js` and exports `computeFee` and `InvalidFeeInputError`.

Out of scope: reading the fee rate from a file or environment, database access, and the offer-acceptance and sale flow (Task 7).

## Glossary

- **Fee_Engine**: The CommonJS module `server/src/services/feeEngine.js` that exports `computeFee` and `InvalidFeeInputError`.
- **Compute_Fee**: The function `computeFee({ salePriceCents, unitCostCents, feeRatePercent })` exported by the Fee_Engine.
- **Invalid_Fee_Input_Error**: The error class exported by the Fee_Engine. It extends `Error` and has `name` equal to `'InvalidFeeInputError'`.
- **Sale_Price_Cents**: The price the buyer paid for the sale, as an integer number of cents.
- **Unit_Cost_Cents**: The seller's per-unit cost basis, as an integer number of cents.
- **Fee_Rate_Percent**: The platform fee rate, an integer from 0 to 100 inclusive, supplied by the caller.
- **Profit_Cents**: Sale_Price_Cents minus Unit_Cost_Cents, an integer number of cents. It may be negative.
- **Fee_Cents**: The platform fee in integer cents.
- **Net_To_Seller_Cents**: Sale_Price_Cents minus Fee_Cents, in integer cents.

## Requirements

### Requirement 1: Input validation

**User Story:** As a developer calling the fee engine, I want invalid inputs rejected with a clear error, so that bad data never produces a silently wrong fee.

#### Acceptance Criteria

1. IF the argument passed to Compute_Fee is not an object, THEN THE Compute_Fee SHALL throw an Invalid_Fee_Input_Error.
2. IF Sale_Price_Cents is not an integer according to `Number.isInteger`, THEN THE Compute_Fee SHALL throw an Invalid_Fee_Input_Error whose message names `salePriceCents`.
3. IF Unit_Cost_Cents is not an integer according to `Number.isInteger`, THEN THE Compute_Fee SHALL throw an Invalid_Fee_Input_Error whose message names `unitCostCents`.
4. IF Fee_Rate_Percent is not an integer according to `Number.isInteger`, THEN THE Compute_Fee SHALL throw an Invalid_Fee_Input_Error whose message names `feeRatePercent`.
5. IF Fee_Rate_Percent is less than 0 or greater than 100, THEN THE Compute_Fee SHALL throw an Invalid_Fee_Input_Error whose message names `feeRatePercent`.
6. THE Compute_Fee SHALL complete all input validation before computing any result.
7. THE Invalid_Fee_Input_Error SHALL extend `Error` and have a `name` property equal to `'InvalidFeeInputError'`.
8. THE Compute_Fee SHALL accept any integer Sale_Price_Cents and any integer Unit_Cost_Cents, including zero and negative differences between them.

### Requirement 2: Profit calculation

**User Story:** As a seller, I want my profit computed from the sale price and my unit cost, so that the fee reflects what I actually earned.

#### Acceptance Criteria

1. THE Compute_Fee SHALL compute Profit_Cents as Sale_Price_Cents minus Unit_Cost_Cents.
2. THE Compute_Fee SHALL return Profit_Cents as the `profitCents` property of its result.

### Requirement 3: Profit-contingent fee

**User Story:** As a seller, I want to pay a fee only when I make a profit, so that the platform never charges me on a loss.

#### Acceptance Criteria

1. IF Profit_Cents is less than or equal to 0, THEN THE Compute_Fee SHALL return a Fee_Cents of 0 regardless of Fee_Rate_Percent.
2. WHEN Profit_Cents is greater than 0, THE Compute_Fee SHALL compute Fee_Cents as `Math.round(profitCents * feeRatePercent / 100)`.
3. WHEN the unrounded fee has a fractional part of exactly one half, THE Compute_Fee SHALL round Fee_Cents up to the next integer.
4. WHEN Fee_Rate_Percent is 0 and Profit_Cents is greater than 0, THE Compute_Fee SHALL return a Fee_Cents of 0.
5. WHEN Fee_Rate_Percent is 100 and Profit_Cents is greater than 0, THE Compute_Fee SHALL return a Fee_Cents equal to Profit_Cents.
6. THE Compute_Fee SHALL use the Fee_Rate_Percent supplied by the caller without a hard-coded default.

### Requirement 4: Net payout and result shape

**User Story:** As a seller, I want to know exactly what I receive after the fee, so that payouts are predictable.

#### Acceptance Criteria

1. THE Compute_Fee SHALL compute Net_To_Seller_Cents as Sale_Price_Cents minus Fee_Cents.
2. THE Compute_Fee SHALL return an object with the properties `feeCents`, `netToSellerCents`, and `profitCents`.
3. THE Compute_Fee SHALL return `feeCents`, `netToSellerCents`, and `profitCents` as integers according to `Number.isInteger`.
4. THE Compute_Fee SHALL return a `feeCents` value for which `Object.is(feeCents, -0)` is false.
5. WHEN Profit_Cents is less than or equal to 0, THE Compute_Fee SHALL return a Net_To_Seller_Cents equal to Sale_Price_Cents.

### Requirement 5: Scope boundaries

**User Story:** As a maintainer, I want the fee engine to stay a pure function, so that it is easy to test and reuse in the sale flow later.

#### Acceptance Criteria

1. THE Fee_Engine SHALL compute results only from the arguments passed to Compute_Fee.
2. THE Fee_Engine SHALL perform no database access, file reads, or environment reads.
3. THE Fee_Engine SHALL be a CommonJS module that exports `computeFee` and `InvalidFeeInputError`.
