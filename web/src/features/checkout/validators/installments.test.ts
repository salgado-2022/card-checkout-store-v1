import { isValidInstallments } from './installments';

describe('isValidInstallments', () => {
  it('accepts 1 and 36, the boundaries of the range', () => {
    expect(isValidInstallments(1)).toBe(true);
    expect(isValidInstallments(36)).toBe(true);
  });

  it('rejects 0 and 37, just outside the range', () => {
    expect(isValidInstallments(0)).toBe(false);
    expect(isValidInstallments(37)).toBe(false);
  });

  it('rejects negative numbers and fractions', () => {
    expect(isValidInstallments(-1)).toBe(false);
    expect(isValidInstallments(1.5)).toBe(false);
  });

  it('rejects NaN and infinite values', () => {
    expect(isValidInstallments(Number.NaN)).toBe(false);
    expect(isValidInstallments(Number.POSITIVE_INFINITY)).toBe(false);
  });
});
