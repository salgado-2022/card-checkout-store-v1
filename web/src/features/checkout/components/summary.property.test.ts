import fc from 'fast-check';
import { computeTotal, isPayEnabled } from './summary';

const RUNS = 100;

// Feature: checkout-web, Property 10: Summary total is always subtotal plus base fee plus delivery fee
// The oracle uses BigInt, so it does not share the Number arithmetic of the implementation.
describe('Property 10: summary total', () => {
  it('equals price times quantity plus both fees, in integer cents', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1_000_000_000_000 }),
        fc.integer({ min: 1, max: 5 }),
        fc.integer({ min: 0, max: 1_000_000_000 }),
        fc.integer({ min: 0, max: 1_000_000_000 }),
        (price, quantity, baseFee, deliveryFee) => {
          const expected = BigInt(price) * BigInt(quantity) + BigInt(baseFee) + BigInt(deliveryFee);

          const total = computeTotal(price, quantity, baseFee, deliveryFee);

          expect(Number.isSafeInteger(total)).toBe(true);
          expect(BigInt(total)).toBe(expected);
        },
      ),
      { numRuns: RUNS },
    );
  });

  it('matches the worked example of the spec: 120.000 x 2 + 3.000 + 8.000 = 251.000 pesos', () => {
    expect(computeTotal(12_000_000, 2, 300_000, 800_000)).toBe(25_100_000);
  });
});

// Feature: checkout-web, Property 11: The pay button is enabled if and only if both checkboxes are checked
describe('Property 11: pay button enablement', () => {
  it('is enabled exactly when both checkboxes are checked', () => {
    fc.assert(
      fc.property(fc.boolean(), fc.boolean(), (termsChecked, personalAuthChecked) => {
        expect(isPayEnabled(termsChecked, personalAuthChecked)).toBe(
          termsChecked && personalAuthChecked,
        );
      }),
      { numRuns: RUNS },
    );
  });
});
