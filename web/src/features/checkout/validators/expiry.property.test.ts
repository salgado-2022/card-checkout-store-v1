import fc from 'fast-check';
import { isValidExpiry, type YearMonth } from './expiry';

// Feature: checkout-web, Property 5: Expiry validator accepts exactly the allowed window
// Oracle: compares (year, month) pairs directly. The expiry year is 2000 + AA and the reference
// months are generated in 2000 to 2099, so every window stays representable.
const expectedExpiry = (mmYY: string, reference: YearMonth): boolean => {
  const match = /^(\d{2})\/(\d{2})$/.exec(mmYY);
  if (match === null) {
    return false;
  }
  const month = Number(match[1]);
  if (month < 1 || month > 12) {
    return false;
  }
  const expiryYear = 2000 + Number(match[2]);
  const notBefore =
    expiryYear > reference.year || (expiryYear === reference.year && month >= reference.month);
  const notTooFar =
    expiryYear < reference.year + 15 ||
    (expiryYear === reference.year + 15 && month <= reference.month);
  return notBefore && notTooFar;
};

const twoDigits = (value: number): string => String(value).padStart(2, '0');

const referenceMonth = fc.record({
  year: fc.integer({ min: 2000, max: 2099 }),
  month: fc.integer({ min: 1, max: 12 }),
});

const expiryCandidate = fc.oneof(
  fc
    .tuple(fc.integer({ min: 0, max: 14 }), fc.integer({ min: 0, max: 99 }))
    .map(([month, year]) => `${twoDigits(month)}/${twoDigits(year)}`),
  fc.constantFrom('', '1/30', '12-30', '12/3', '123/30', 'ab/cd'),
);

describe('Feature: checkout-web, Property 5: Expiry validator accepts exactly the allowed window', () => {
  it('returns true exactly when the expiry is in the 15-year window from the reference month', () => {
    fc.assert(
      fc.property(expiryCandidate, referenceMonth, (mmYY, reference) => {
        expect(isValidExpiry(mmYY, reference)).toBe(expectedExpiry(mmYY, reference));
      }),
      { numRuns: 100 },
    );
  });

  it('accepts the reference month itself for any reference', () => {
    fc.assert(
      fc.property(referenceMonth, (reference) => {
        expect(
          isValidExpiry(
            `${twoDigits(reference.month)}/${twoDigits(reference.year % 100)}`,
            reference,
          ),
        ).toBe(true);
      }),
      { numRuns: 100 },
    );
  });
});
