const MIN_FULL_NAME_LENGTH = 3;
const MAX_FULL_NAME_LENGTH = 80;
const MAX_EMAIL_LENGTH = 120;
const EMAIL_PATTERN = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
const PHONE_PATTERN = /^3\d{9}$/;

// Length counts code points, so an accented letter counts as one character.
function characterCount(value: string): number {
  return [...value].length;
}

// Accepts a full name of 3 to 80 characters.
export function isValidFullName(value: string): boolean {
  const length = characterCount(value);
  return length >= MIN_FULL_NAME_LENGTH && length <= MAX_FULL_NAME_LENGTH;
}

// Accepts an email of at most 120 characters with one "@", a domain and a top-level domain of
// at least two letters.
export function isValidEmail(value: string): boolean {
  return characterCount(value) <= MAX_EMAIL_LENGTH && EMAIL_PATTERN.test(value);
}

// Accepts a Colombian mobile phone: exactly 10 digits, starting with 3.
export function isValidPhone(value: string): boolean {
  return PHONE_PATTERN.test(value);
}
