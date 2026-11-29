const HOLDER_PATTERN = /^[\p{L} ]+$/u;
const MIN_HOLDER_LENGTH = 5;
const MAX_HOLDER_LENGTH = 50;

// Accepts a cardholder name of 5 to 50 characters made of Unicode letters (accents and ñ
// included) and ASCII spaces. Length counts code points, so each accented letter counts as one.
export function isValidCardHolder(value: string): boolean {
  const length = [...value].length;
  if (length < MIN_HOLDER_LENGTH || length > MAX_HOLDER_LENGTH) {
    return false;
  }
  return HOLDER_PATTERN.test(value);
}
