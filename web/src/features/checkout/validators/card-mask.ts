import type { CardBrand } from '../../../shared/api/types';

// Longest card number accepted by any brand (VISA allows 19 digits).
export const MAX_CARD_DIGITS = 19;
const LAST_DIGITS_COUNT = 4;
const MASK = '••••';
const BRAND_LABELS: Readonly<Record<CardBrand, string>> = {
  VISA: 'VISA',
  MASTERCARD: 'MasterCard',
};

// Keeps only the decimal digits of the input and caps them at MAX_CARD_DIGITS.
export function cardDigits(value: string): string {
  return value.replace(/\D/g, '').slice(0, MAX_CARD_DIGITS);
}

// Groups the digits of the input in blocks of 4 separated by one space, as the user types.
// A trailing space is never added, so the caret never lands after an empty group.
export function groupCardNumber(value: string): string {
  return cardDigits(value).replace(/(\d{4})(?=\d)/g, '$1 ');
}

// Returns the last four digits of the card number, or fewer if the input is shorter.
export function lastFourDigits(value: string): string {
  return cardDigits(value).slice(-LAST_DIGITS_COUNT);
}

// Returns the display label for a brand, for example "VISA" or "MasterCard".
export function brandLabel(brand: CardBrand): string {
  return BRAND_LABELS[brand];
}

// Builds the masked card summary shown to the shopper, for example "VISA •••• 4242".
export function maskedCardLabel(brand: CardBrand, lastFour: string): string {
  return `${brandLabel(brand)} ${MASK} ${lastFour}`;
}
