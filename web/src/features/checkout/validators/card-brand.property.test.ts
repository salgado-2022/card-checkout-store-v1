import fc from 'fast-check';
import type { CardBrand } from '../../../shared/api/types';
import { detectBrand } from './card-brand';

// Feature: checkout-web, Property 3: Brand detection matches the prefix/length table exactly

// Independent oracle written from the spec table, not from the implementation.
// MasterCard prefixes: 51-55, and 2221-2720 (2221-2229, 223x-229x, 23xx-26xx, 270x, 271x, 2720).
const VISA_OK = (number: string): boolean =>
  /^4/.test(number) && [13, 16, 19].includes(number.length);
const MASTERCARD_PREFIX = /^(5[1-5]|222[1-9]|22[3-9]\d|2[3-6]\d\d|270\d|271\d|2720)/;
const MASTERCARD_OK = (number: string): boolean =>
  MASTERCARD_PREFIX.test(number) && number.length === 16;

function expectedBrand(number: string): CardBrand | null {
  if (VISA_OK(number)) {
    return 'VISA';
  }
  if (MASTERCARD_OK(number)) {
    return 'MASTERCARD';
  }
  return null;
}

// Prefixes on and around the range boundaries, so the generator reaches the edges often.
const boundaryPrefix = fc.constantFrom(
  '',
  '4',
  '5',
  '50',
  '51',
  '55',
  '56',
  '2',
  '22',
  '2220',
  '2221',
  '2229',
  '2230',
  '2499',
  '2700',
  '2719',
  '2720',
  '2721',
  '37',
);
const digitString = fc.stringMatching(/^\d{0,22}$/);
const candidate = fc.tuple(boundaryPrefix, digitString).map(([prefix, tail]) => prefix + tail);

describe('Feature: checkout-web, Property 3: Brand detection matches the prefix/length table exactly', () => {
  it('returns exactly the brand given by the prefix and length table for any digit string', () => {
    fc.assert(
      fc.property(candidate, (number) => {
        expect(detectBrand(number)).toBe(expectedBrand(number));
      }),
      { numRuns: 100 },
    );
  });

  it('returns null for any string that contains a non-digit character', () => {
    fc.assert(
      fc.property(
        candidate,
        fc.constantFrom(' ', '-', 'a', 'x', '.'),
        fc.nat(),
        (number, marker, position) => {
          const index = position % (number.length + 1);
          const withMarker = `${number.slice(0, index)}${marker}${number.slice(index)}`;
          expect(detectBrand(withMarker)).toBeNull();
        },
      ),
      { numRuns: 100 },
    );
  });
});
