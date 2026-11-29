const MIN_ADDRESS_LINE1_LENGTH = 5;
const MAX_ADDRESS_LINE1_LENGTH = 120;
const MAX_ADDRESS_LINE2_LENGTH = 60;
const MIN_CITY_LENGTH = 2;
const MAX_CITY_LENGTH = 60;
const POSTAL_CODE_PATTERN = /^\d{6}$/;

// Length counts code points, so an accented letter counts as one character.
function characterCount(value: string): number {
  return [...value].length;
}

// Accepts the main address line of 5 to 120 characters.
export function isValidAddressLine1(value: string): boolean {
  const length = characterCount(value);
  return length >= MIN_ADDRESS_LINE1_LENGTH && length <= MAX_ADDRESS_LINE1_LENGTH;
}

// Accepts the optional second address line: empty, or at most 60 characters.
export function isValidAddressLine2(value: string): boolean {
  return characterCount(value) <= MAX_ADDRESS_LINE2_LENGTH;
}

// Accepts a city of 2 to 60 characters.
export function isValidCity(value: string): boolean {
  const length = characterCount(value);
  return length >= MIN_CITY_LENGTH && length <= MAX_CITY_LENGTH;
}

// Accepts the optional postal code: empty, or exactly 6 digits.
export function isValidPostalCode(value: string): boolean {
  return value === '' || POSTAL_CODE_PATTERN.test(value);
}
