'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { computeFee, InvalidFeeInputError } = require('../src/services/feeEngine.js');

// ─── Unit Tests: valid fee calculations ──────────────────────────────────────

test('clean round number: sale 1500, cost 1000, rate 20', () => {
  const r = computeFee({ salePriceCents: 1500, unitCostCents: 1000, feeRatePercent: 20 });
  assert.equal(r.profitCents, 500);
  assert.equal(r.feeCents, 100);
  assert.equal(r.netToSellerCents, 1400);
});

test('fee needing rounding: sale 1033, cost 1000, rate 15 -> fee 5 (4.95 rounds up)', () => {
  const r = computeFee({ salePriceCents: 1033, unitCostCents: 1000, feeRatePercent: 15 });
  assert.equal(r.profitCents, 33);
  assert.equal(r.feeCents, 5);
  assert.equal(r.netToSellerCents, 1028);
});

test('half-up: profit 50 at rate 1 -> fee 1 (0.5 rounds up)', () => {
  const r = computeFee({ salePriceCents: 1050, unitCostCents: 1000, feeRatePercent: 1 });
  assert.equal(r.profitCents, 50);
  assert.equal(r.feeCents, 1);
  assert.equal(r.netToSellerCents, 1049);
});

test('half-up: profit 10 at rate 15 -> fee 2 (1.5 rounds up)', () => {
  const r = computeFee({ salePriceCents: 1010, unitCostCents: 1000, feeRatePercent: 15 });
  assert.equal(r.profitCents, 10);
  assert.equal(r.feeCents, 2);
  assert.equal(r.netToSellerCents, 1008);
});

test('break-even: sale 1000, cost 1000, rate 20 -> no fee', () => {
  const r = computeFee({ salePriceCents: 1000, unitCostCents: 1000, feeRatePercent: 20 });
  assert.equal(r.profitCents, 0);
  assert.equal(r.feeCents, 0);
  assert.equal(r.netToSellerCents, 1000);
});

test('loss: sale 800, cost 1000, rate 20 -> no fee', () => {
  const r = computeFee({ salePriceCents: 800, unitCostCents: 1000, feeRatePercent: 20 });
  assert.equal(r.profitCents, -200);
  assert.equal(r.feeCents, 0);
  assert.equal(r.netToSellerCents, 800);
});

test('loss at rate 100 still produces fee 0', () => {
  const r = computeFee({ salePriceCents: 800, unitCostCents: 1000, feeRatePercent: 100 });
  assert.equal(r.profitCents, -200);
  assert.equal(r.feeCents, 0);
  assert.equal(r.netToSellerCents, 800);
});

test('rate 0 on a profitable sale -> fee 0', () => {
  const r = computeFee({ salePriceCents: 1500, unitCostCents: 1000, feeRatePercent: 0 });
  assert.equal(r.profitCents, 500);
  assert.equal(r.feeCents, 0);
  assert.equal(r.netToSellerCents, 1500);
});

test('rate 100 on a profitable sale -> fee equals profit, net equals unit cost', () => {
  const r = computeFee({ salePriceCents: 1500, unitCostCents: 1000, feeRatePercent: 100 });
  assert.equal(r.profitCents, 500);
  assert.equal(r.feeCents, r.profitCents);
  assert.equal(r.netToSellerCents, 1000);
});

test('result fields are integers and feeCents is never -0', () => {
  const cases = [
    { salePriceCents: 800, unitCostCents: 1000, feeRatePercent: 20 }, // loss
    { salePriceCents: 1000, unitCostCents: 1000, feeRatePercent: 20 }, // break-even
    { salePriceCents: 1500, unitCostCents: 1000, feeRatePercent: 0 }, // rate 0
    { salePriceCents: 1033, unitCostCents: 1000, feeRatePercent: 15 }, // rounded
  ];
  for (const input of cases) {
    const r = computeFee(input);
    assert.ok(Number.isInteger(r.feeCents), 'feeCents is an integer');
    assert.ok(Number.isInteger(r.netToSellerCents), 'netToSellerCents is an integer');
    assert.ok(Number.isInteger(r.profitCents), 'profitCents is an integer');
    assert.equal(Object.is(r.feeCents, -0), false, 'feeCents is not -0');
  }
});

// ─── Unit Tests: invalid input handling ──────────────────────────────────────

const isInvalidFeeInputError = (err) => err.name === 'InvalidFeeInputError';
const validInput = { salePriceCents: 1500, unitCostCents: 1000, feeRatePercent: 20 };

for (const bad of [1500.5, '1500', null, NaN, undefined]) {
  test(`invalid salePriceCents ${String(bad)} (${typeof bad}) throws InvalidFeeInputError`, () => {
    assert.throws(() => computeFee({ ...validInput, salePriceCents: bad }), isInvalidFeeInputError);
  });
}

for (const bad of [999.9, '1000', undefined, NaN]) {
  test(`invalid unitCostCents ${String(bad)} (${typeof bad}) throws InvalidFeeInputError`, () => {
    assert.throws(() => computeFee({ ...validInput, unitCostCents: bad }), isInvalidFeeInputError);
  });
}

for (const bad of [-1, 100.01, NaN, Infinity, -Infinity, '20', null, undefined]) {
  test(`invalid feeRatePercent ${String(bad)} (${typeof bad}) throws InvalidFeeInputError`, () => {
    assert.throws(() => computeFee({ ...validInput, feeRatePercent: bad }), isInvalidFeeInputError);
  });
}

test('computeFee() with no argument throws InvalidFeeInputError', () => {
  assert.throws(() => computeFee(), isInvalidFeeInputError);
});

test('computeFee(null) throws InvalidFeeInputError', () => {
  assert.throws(() => computeFee(null), isInvalidFeeInputError);
});

test('boundary fee rates 0 and 100 do not throw', () => {
  assert.doesNotThrow(() => computeFee({ ...validInput, feeRatePercent: 0 }));
  assert.doesNotThrow(() => computeFee({ ...validInput, feeRatePercent: 100 }));
});

test('validation runs before the loss rule: loss sale with rate 150 still throws', () => {
  assert.throws(
    () => computeFee({ salePriceCents: 800, unitCostCents: 1000, feeRatePercent: 150 }),
    isInvalidFeeInputError
  );
});

// ─── Property Tests ──────────────────────────────────────────────────────────

const fc = require('fast-check');

const NUM_RUNS = { numRuns: 200 };
const priceArb = fc.integer({ min: 0, max: 10000000 });
const intRateArb = fc.integer({ min: 0, max: 100 });
const dblRateArb = fc.double({ min: 0, max: 100, noNaN: true });

const rateVariants = [
  ['integer rate', intRateArb],
  ['fractional rate', dblRateArb],
];

// Feature: fee-engine, Property 1: Fee is never negative
// **Validates: Requirements 3.1, 3.2, 4.3, 4.4**
for (const [label, rateArb] of rateVariants) {
  test(`Property 1: fee is never negative or -0 (${label})`, () => {
    fc.assert(
      fc.property(priceArb, priceArb, rateArb, (salePriceCents, unitCostCents, feeRatePercent) => {
        const { feeCents } = computeFee({ salePriceCents, unitCostCents, feeRatePercent });
        return feeCents >= 0 && !Object.is(feeCents, -0);
      }),
      NUM_RUNS
    );
  });
}

// Feature: fee-engine, Property 2: Fee never exceeds profit
// **Validates: Requirements 3.1, 3.2**
for (const [label, rateArb] of rateVariants) {
  test(`Property 2: fee never exceeds max(profit, 0) (${label})`, () => {
    fc.assert(
      fc.property(priceArb, priceArb, rateArb, (salePriceCents, unitCostCents, feeRatePercent) => {
        const { feeCents } = computeFee({ salePriceCents, unitCostCents, feeRatePercent });
        const profitCents = salePriceCents - unitCostCents;
        return feeCents <= Math.max(profitCents, 0);
      }),
      NUM_RUNS
    );
  });
}

// Feature: fee-engine, Property 3: Net, fee, and profit are consistent integers
// **Validates: Requirements 2.1, 2.2, 4.1, 4.2, 4.3**
for (const [label, rateArb] of rateVariants) {
  test(`Property 3: net + fee === sale price, all integers (${label})`, () => {
    fc.assert(
      fc.property(priceArb, priceArb, rateArb, (salePriceCents, unitCostCents, feeRatePercent) => {
        const { feeCents, netToSellerCents, profitCents } = computeFee({
          salePriceCents,
          unitCostCents,
          feeRatePercent,
        });
        return (
          profitCents === salePriceCents - unitCostCents &&
          netToSellerCents + feeCents === salePriceCents &&
          netToSellerCents === salePriceCents - feeCents &&
          Number.isInteger(feeCents) &&
          Number.isInteger(netToSellerCents) &&
          Number.isInteger(profitCents)
        );
      }),
      NUM_RUNS
    );
  });
}

// Feature: fee-engine, Property 4: Loss or break-even sales never incur a fee
// **Validates: Requirements 3.1, 4.5**
for (const [label, rateArb] of rateVariants) {
  test(`Property 4: loss or break-even sale has fee 0 and net equals sale price (${label})`, () => {
    fc.assert(
      fc.property(
        priceArb,
        priceArb,
        rateArb,
        (a, b, feeRatePercent) => {
          // Force salePriceCents <= unitCostCents
          const salePriceCents = Math.min(a, b);
          const unitCostCents = Math.max(a, b);
          const { feeCents, netToSellerCents } = computeFee({
            salePriceCents,
            unitCostCents,
            feeRatePercent,
          });
          return feeCents === 0 && netToSellerCents === salePriceCents;
        }
      ),
      NUM_RUNS
    );
  });
}

// Feature: fee-engine, Property 5: Fee is monotone non-decreasing in the fee rate
// **Validates: Requirements 3.2, 3.6**
test('Property 5: fee is monotone non-decreasing in the fee rate', () => {
  fc.assert(
    fc.property(
      priceArb,
      priceArb,
      intRateArb,
      intRateArb,
      (salePriceCents, unitCostCents, rateA, rateB) => {
        const r1 = Math.min(rateA, rateB);
        const r2 = Math.max(rateA, rateB);
        const low = computeFee({ salePriceCents, unitCostCents, feeRatePercent: r1 });
        const high = computeFee({ salePriceCents, unitCostCents, feeRatePercent: r2 });
        return low.feeCents <= high.feeCents;
      }
    ),
    NUM_RUNS
  );
});
