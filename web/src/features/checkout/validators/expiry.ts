// A calendar month. Callers pass the reference month explicitly, so the validator never reads the
// clock and tests stay deterministic.
export interface YearMonth {
  readonly year: number;
  readonly month: number;
}

const EXPIRY_PATTERN = /^(0[1-9]|1[0-2])\/(\d{2})$/;
const CENTURY_BASE_YEAR = 2000;
const MAX_MONTHS_AHEAD = 15 * 12;

// Checks an expiry in MM/AA format. The month must be 01 to 12, the year is read as 20AA, and the
// expiry must not be before the reference month nor more than 15 years after it.
export function isValidExpiry(mmYY: string, referenceMonth: YearMonth): boolean {
  const match = EXPIRY_PATTERN.exec(mmYY);
  if (match === null) {
    return false;
  }
  const month = Number(match[1]);
  const year = CENTURY_BASE_YEAR + Number(match[2]);
  const monthsAhead =
    year * 12 + (month - 1) - (referenceMonth.year * 12 + (referenceMonth.month - 1));
  return monthsAhead >= 0 && monthsAhead <= MAX_MONTHS_AHEAD;
}
