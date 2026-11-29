'use strict';

class InvalidFeeInputError extends Error {
  constructor(message) {
    super(message);
    this.name = 'InvalidFeeInputError';
  }
}

/**
 * Profit-contingent fee (business rules, section 4). Pure function: all money in integer cents.
 *
 *   profit_cents = sale_price_cents - unit_cost_cents
 *   fee_cents    = 0 if profit_cents <= 0 else round(profit_cents * feeRatePercent / 100)
 *   net_to_seller_cents = sale_price_cents - fee_cents
 *
 * Math.round rounds half up for the non-negative values reached here.
 *
 * @param {{ salePriceCents: number, unitCostCents: number, feeRatePercent: number }} input
 * @returns {{ feeCents: number, netToSellerCents: number, profitCents: number }}
 */
function computeFee(input) {
  // Validate everything before computing anything.
  if (typeof input !== 'object' || input === null) {
    throw new InvalidFeeInputError('computeFee requires an options object');
  }
  const { salePriceCents, unitCostCents, feeRatePercent } = input;
  if (!Number.isInteger(salePriceCents)) {
    throw new InvalidFeeInputError('salePriceCents must be an integer number of cents');
  }
  if (!Number.isInteger(unitCostCents)) {
    throw new InvalidFeeInputError('unitCostCents must be an integer number of cents');
  }
  if (
    typeof feeRatePercent !== 'number' ||
    !Number.isFinite(feeRatePercent) ||
    feeRatePercent < 0 ||
    feeRatePercent > 100
  ) {
    throw new InvalidFeeInputError('feeRatePercent must be a finite number between 0 and 100');
  }

  const profitCents = salePriceCents - unitCostCents;
  const feeCents = profitCents <= 0 ? 0 : Math.round((profitCents * feeRatePercent) / 100);
  const netToSellerCents = salePriceCents - feeCents;

  // "+ 0" normalizes -0 to 0 (e.g. an input of -0 cents).
  return {
    feeCents: feeCents + 0,
    netToSellerCents: netToSellerCents + 0,
    profitCents: profitCents + 0,
  };
}

module.exports = { computeFee, InvalidFeeInputError };
