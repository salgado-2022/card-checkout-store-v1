const CENTS_PER_PESO = 100;
const THOUSANDS_SEPARATOR = '.';
const CURRENCY_PREFIX = '$ ';

// Formats integer COP cents as es-CO pesos without decimals, e.g. 12000000 -> "$ 120.000".
// The grouping is built by hand instead of Intl.NumberFormat: the separator Intl emits for
// es-CO (a plain or narrow no-break space in some ICU builds) depends on the runtime, and
// the UI and the tests need the same bytes everywhere. Cents are rounded half up to whole pesos.
export function formatCop(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) {
    throw new RangeError(`formatCop expects a non-negative integer amount in cents, got ${cents}`);
  }

  const pesos = Math.floor((cents + CENTS_PER_PESO / 2) / CENTS_PER_PESO);
  const digits = String(pesos);
  const groups: string[] = [];

  for (let end = digits.length; end > 0; end -= 3) {
    groups.unshift(digits.slice(Math.max(0, end - 3), end));
  }

  return `${CURRENCY_PREFIX}${groups.join(THOUSANDS_SEPARATOR)}`;
}
