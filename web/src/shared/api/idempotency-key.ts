// One key per Payment_Attempt. A UUID v4 is 36 characters from hex digits and dashes, which fits
// the API rule of 8 to 128 characters from letters, digits, `.`, `_` and `-`.
export function generateIdempotencyKey(): string {
  return crypto.randomUUID();
}
