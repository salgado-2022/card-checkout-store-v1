const MIN_INSTALLMENTS = 1;
const MAX_INSTALLMENTS = 36;

// Accepts a whole number of installments from 1 to 36. Fractions and non-finite numbers are rejected.
export function isValidInstallments(value: number): boolean {
  return Number.isInteger(value) && value >= MIN_INSTALLMENTS && value <= MAX_INSTALLMENTS;
}
