import type { CardBrand } from '../../../shared/api/types';

const DIGITS_ONLY = /^\d+$/;
const VISA_PREFIX = '4';
const VISA_LENGTHS: readonly number[] = [13, 16, 19];
const MASTERCARD_LENGTH = 16;
const MASTERCARD_RANGE_PREFIX = /^5[1-5]|^(222[1-9]|22[3-9]\d|2[3-6]\d\d|270\d|271\d|2720)/;

// Classifies a string of decimal digits by its issuer prefix and length.
// VISA starts with 4 and has 13, 16 or 19 digits. MasterCard has 16 digits and starts with
// 51-55 or 2221-2720. Any other input, including non-digit characters, returns null.
export function detectBrand(number: string): CardBrand | null {
  if (!DIGITS_ONLY.test(number)) {
    return null;
  }
  if (number.startsWith(VISA_PREFIX) && VISA_LENGTHS.includes(number.length)) {
    return 'VISA';
  }
  if (number.length === MASTERCARD_LENGTH && MASTERCARD_RANGE_PREFIX.test(number)) {
    return 'MASTERCARD';
  }
  return null;
}
