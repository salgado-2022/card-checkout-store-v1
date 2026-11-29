const CVC_PATTERN = /^\d{3}$/;

// Accepts a card security code of exactly 3 ASCII digits.
export function isValidCvc(value: string): boolean {
  return CVC_PATTERN.test(value);
}
