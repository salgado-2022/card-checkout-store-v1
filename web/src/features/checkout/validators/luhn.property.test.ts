import fc from 'fast-check';
import { passesLuhn } from './luhn';

// Feature: checkout-web, Property 2: Luhn check accepts constructed-valid numbers and rejects single-digit mutations

// Returns the digit that makes the full number pass Luhn. The payload's rightmost digit is the
// first one doubled, because the check digit sits in the position that is not doubled.
function luhnCheckDigit(payload: string): string {
  let sum = 0;
  let shouldDouble = true;
  for (let index = payload.length - 1; index >= 0; index -= 1) {
    let digit = Number(payload.charAt(index));
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) {
        digit -= 9;
      }
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return String((10 - (sum % 10)) % 10);
}

const digit = fc.integer({ min: 0, max: 9 });
const payload = fc.array(digit, { minLength: 1, maxLength: 18 }).map((digits) => digits.join(''));
const validNumber = payload.map((body) => `${body}${luhnCheckDigit(body)}`);

describe('Feature: checkout-web, Property 2: Luhn check accepts constructed-valid numbers and rejects single-digit mutations', () => {
  it('accepts every number whose check digit was constructed to satisfy Luhn', () => {
    fc.assert(
      fc.property(validNumber, (number) => {
        expect(passesLuhn(number)).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it('rejects every valid number with one digit replaced by a different digit', () => {
    // Any single-digit change breaks Luhn: a non-doubled digit shifts the sum by 1 to 9, and
    // the doubled-and-reduced mapping of digits 0 to 9 is injective, so the sum always changes mod 10.
    fc.assert(
      fc.property(
        validNumber,
        fc.nat(),
        fc.integer({ min: 1, max: 9 }),
        (number, position, offset) => {
          const index = position % number.length;
          const original = Number(number.charAt(index));
          const replacement = String((original + offset) % 10);
          const mutated = `${number.slice(0, index)}${replacement}${number.slice(index + 1)}`;
          expect(mutated).not.toBe(number);
          expect(passesLuhn(mutated)).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });
});
