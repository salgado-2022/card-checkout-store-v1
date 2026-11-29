import fc from 'fast-check';
import { isValidCardHolder } from './card-holder';

// Feature: checkout-web, Property 4: Card holder validator accepts exactly the allowed alphabet and length
// Oracle: a code point is a letter when it matches \p{L}; the only other allowed character is a space.
const LETTER = /^\p{L}$/u;
const MIN_LENGTH = 5;
const MAX_LENGTH = 50;

const expectedHolder = (value: string): boolean => {
  const characters = [...value];
  return (
    characters.length >= MIN_LENGTH &&
    characters.length <= MAX_LENGTH &&
    characters.every((character) => LETTER.test(character) || character === ' ')
  );
};

const holderCharacter = fc.constantFrom(
  ...'abcXYZ'.split(''),
  'ñ',
  'Ñ',
  'á',
  'é',
  'í',
  'ó',
  'ú',
  'ü',
  'Á',
  ' ',
  ' ',
  '0',
  '9',
  '-',
  "'",
  '.',
  '\t',
  '中',
);

const holderCandidate = fc.oneof(
  fc.array(holderCharacter, { maxLength: 70 }).map((characters) => characters.join('')),
  fc.string({ maxLength: 70 }),
  fc.string({ unit: 'grapheme', maxLength: 70 }),
);

describe('Feature: checkout-web, Property 4: Card holder validator accepts exactly the allowed alphabet and length', () => {
  it('returns true exactly when the length is 5 to 50 and every character is a letter or a space', () => {
    fc.assert(
      fc.property(holderCandidate, (value) => {
        expect(isValidCardHolder(value)).toBe(expectedHolder(value));
      }),
      { numRuns: 100 },
    );
  });

  it('accepts every constructed letters-and-spaces string of 5 to 50 characters', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...'abcdefghijklmnopqrstuvwxyzñáéíóúü '.split('')), {
          minLength: MIN_LENGTH,
          maxLength: MAX_LENGTH,
        }),
        (characters) => {
          expect(isValidCardHolder(characters.join(''))).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });
});
