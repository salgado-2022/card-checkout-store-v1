import { passesLuhn } from './luhn';

describe('passesLuhn', () => {
  it('accepts the VISA test number 4242 4242 4242 4242 once spaces are removed', () => {
    expect(passesLuhn('4242424242424242')).toBe(true);
  });

  it('accepts the MasterCard test number 5555 5555 5555 4444', () => {
    expect(passesLuhn('5555555555554444')).toBe(true);
  });

  it('rejects a single-digit mutation of a valid number', () => {
    expect(passesLuhn('4242424242424243')).toBe(false);
  });

  it('rejects empty input and any non-digit character', () => {
    expect(passesLuhn('')).toBe(false);
    expect(passesLuhn('4242 4242 4242 4242')).toBe(false);
    expect(passesLuhn('42a2424242424242')).toBe(false);
  });
});
