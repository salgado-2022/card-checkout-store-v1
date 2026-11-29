import fc from 'fast-check';
import { isValidInstallments } from './installments';

// Feature: checkout-web, Property 6: CVC and installment validators accept exactly their declared ranges
// Oracle: a whole number from 1 to 36 inclusive.
const expectedInstallments = (value: number): boolean =>
  Number.isInteger(value) && value >= 1 && value <= 36;

describe('Feature: checkout-web, Property 6: CVC and installment validators accept exactly their declared ranges', () => {
  it('accepts installments exactly when they are whole numbers from 1 to 36', () => {
    fc.assert(
      fc.property(fc.integer({ min: -50, max: 100 }), (value) => {
        expect(isValidInstallments(value)).toBe(expectedInstallments(value));
      }),
      { numRuns: 100 },
    );
  });

  it('rejects non-integer numbers', () => {
    fc.assert(
      fc.property(
        fc.double({ noNaN: true, noDefaultInfinity: true, min: 0.01, max: 40 }),
        (value) => {
          fc.pre(!Number.isInteger(value));
          expect(isValidInstallments(value)).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });
});
