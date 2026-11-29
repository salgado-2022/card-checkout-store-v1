import { isValidExpiry } from './expiry';

const NOVEMBER_2026 = { year: 2026, month: 11 };

describe('isValidExpiry', () => {
  it('accepts an expiry in the current month', () => {
    expect(isValidExpiry('11/26', NOVEMBER_2026)).toBe(true);
  });

  it('rejects an expiry in the previous month', () => {
    expect(isValidExpiry('10/26', NOVEMBER_2026)).toBe(false);
  });

  it('accepts the month of January of the current year and rejects December of the previous year', () => {
    expect(isValidExpiry('01/26', { year: 2026, month: 1 })).toBe(true);
    expect(isValidExpiry('12/25', NOVEMBER_2026)).toBe(false);
  });

  it('accepts the same month exactly 15 years ahead and rejects one month later', () => {
    expect(isValidExpiry('11/41', NOVEMBER_2026)).toBe(true);
    expect(isValidExpiry('12/41', NOVEMBER_2026)).toBe(false);
  });

  it('rejects an empty string and values without the slash', () => {
    expect(isValidExpiry('', NOVEMBER_2026)).toBe(false);
    expect(isValidExpiry('1126', NOVEMBER_2026)).toBe(false);
  });

  it('rejects months outside 01 to 12', () => {
    expect(isValidExpiry('00/30', NOVEMBER_2026)).toBe(false);
    expect(isValidExpiry('13/30', NOVEMBER_2026)).toBe(false);
  });

  it('rejects a year with one digit or a non-digit character', () => {
    expect(isValidExpiry('11/2', NOVEMBER_2026)).toBe(false);
    expect(isValidExpiry('11/2a', NOVEMBER_2026)).toBe(false);
  });

  it('rejects a month without leading zero', () => {
    expect(isValidExpiry('1/30', NOVEMBER_2026)).toBe(false);
  });

  it('uses the injected reference month, not the clock', () => {
    expect(isValidExpiry('03/30', { year: 2030, month: 3 })).toBe(true);
    expect(isValidExpiry('03/30', { year: 2030, month: 4 })).toBe(false);
  });
});
