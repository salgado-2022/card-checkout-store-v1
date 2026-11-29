import fc from 'fast-check';
import { isValidCvc } from './cvc';

// Feature: checkout-web, Property 6: CVC and installment validators accept exactly their declared ranges
// Oracle: exactly three ASCII digits.
const expectedCvc = (value: string): boolean => /^[0-9]{3}$/.test(value);

const cvcCandidate = fc.oneof(
  fc.stringMatching(/^[0-9]{0,5}$/),
  fc.stringMatching(/^[0-9a-zA-Z ]{0,5}$/),
  fc.string({ maxLength: 5 }),
);

describe('Feature: checkout-web, Property 6: CVC and installment validators accept exactly their declared ranges', () => {
  it('accepts a CVC exactly when it is 3 ASCII digits', () => {
    fc.assert(
      fc.property(cvcCandidate, (value) => {
        expect(isValidCvc(value)).toBe(expectedCvc(value));
      }),
      { numRuns: 100 },
    );
  });

  it('accepts every 3-digit string', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[0-9]{3}$/), (value) => {
        expect(isValidCvc(value)).toBe(true);
      }),
      { numRuns: 100 },
    );
  });
});
