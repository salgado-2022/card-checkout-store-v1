const DIGITS_ONLY = /^\d+$/;
const LUHN_MODULUS = 10;

// Checks the Luhn checksum of a string of decimal digits. Working from the rightmost digit, every
// second digit is doubled and its digits are summed. The number is valid when the total is a
// multiple of 10. Any input that is empty or contains a non-digit character returns false.
export function passesLuhn(number: string): boolean {
  if (!DIGITS_ONLY.test(number)) {
    return false;
  }
  let sum = 0;
  let shouldDouble = false;
  for (let index = number.length - 1; index >= 0; index -= 1) {
    let digit = Number(number.charAt(index));
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) {
        digit -= 9;
      }
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % LUHN_MODULUS === 0;
}
