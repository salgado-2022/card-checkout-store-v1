import { isValidCvc } from './cvc';

describe('isValidCvc', () => {
  it('accepts exactly 3 digits', () => {
    expect(isValidCvc('123')).toBe(true);
    expect(isValidCvc('000')).toBe(true);
  });

  it('rejects the empty string, 2 digits and 4 digits', () => {
    expect(isValidCvc('')).toBe(false);
    expect(isValidCvc('12')).toBe(false);
    expect(isValidCvc('1234')).toBe(false);
  });

  it('rejects letters, spaces and signs', () => {
    expect(isValidCvc('12a')).toBe(false);
    expect(isValidCvc(' 12')).toBe(false);
    expect(isValidCvc('-12')).toBe(false);
  });
});
