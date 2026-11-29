import fc from 'fast-check';
import { isValidEmail, isValidFullName, isValidPhone } from './contact';

// Feature: checkout-web, Property 8: Contact and address validators accept exactly their declared length/format ranges
// Oracles follow Requirements 7.1 and 7.2. Length counts code points.
const codePointLength = (value: string): number => [...value].length;

const expectedFullName = (value: string): boolean => {
  const length = codePointLength(value);
  return length >= 3 && length <= 80;
};

const expectedEmail = (value: string): boolean =>
  codePointLength(value) <= 120 &&
  /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/.test(value);

const expectedPhone = (value: string): boolean => /^3[0-9]{9}$/.test(value);

const textCandidate = fc.oneof(
  fc.string({ maxLength: 130 }),
  fc.string({ unit: 'grapheme', maxLength: 130 }),
  fc.stringMatching(/^[A-Za-z0-9 .@_+-]{0,130}$/),
);

const emailCandidate = fc.oneof(
  fc
    .tuple(
      fc.stringMatching(/^[A-Za-z0-9._%+-]{1,100}$/),
      fc.stringMatching(/^[a-z0-9-]{1,60}$/),
      fc.stringMatching(/^[a-z]{1,5}$/),
    )
    .map(([local, domain, tld]) => `${local}@${domain}.${tld}`),
  textCandidate,
);

const phoneCandidate = fc.oneof(
  fc.stringMatching(/^[0-9]{0,13}$/),
  fc.stringMatching(/^[0-9 +a-z]{0,13}$/),
  fc.string({ maxLength: 13 }),
);

describe('Feature: checkout-web, Property 8: Contact and address validators accept exactly their declared length/format ranges', () => {
  it('isValidFullName accepts exactly 3 to 80 code points', () => {
    fc.assert(
      fc.property(textCandidate, (value) => {
        expect(isValidFullName(value)).toBe(expectedFullName(value));
      }),
      { numRuns: 100 },
    );
  });

  it('isValidEmail accepts exactly the valid format of at most 120 code points', () => {
    fc.assert(
      fc.property(emailCandidate, (value) => {
        expect(isValidEmail(value)).toBe(expectedEmail(value));
      }),
      { numRuns: 100 },
    );
  });

  it('isValidPhone accepts exactly 10 digits starting with 3', () => {
    fc.assert(
      fc.property(phoneCandidate, (value) => {
        expect(isValidPhone(value)).toBe(expectedPhone(value));
      }),
      { numRuns: 100 },
    );
  });
});
