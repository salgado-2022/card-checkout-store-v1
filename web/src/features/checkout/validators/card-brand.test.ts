import { detectBrand } from './card-brand';

describe('detectBrand', () => {
  it('classifies 4242 4242 4242 4242 as VISA', () => {
    expect(detectBrand('4242424242424242')).toBe('VISA');
  });

  it('classifies 5555 5555 5555 4444 as MASTERCARD', () => {
    expect(detectBrand('5555555555554444')).toBe('MASTERCARD');
  });

  it('rejects AMEX-style numbers starting with 37', () => {
    expect(detectBrand('378282246310005')).toBeNull();
  });

  it('accepts VISA with 13, 16 and 19 digits and rejects other VISA lengths', () => {
    expect(detectBrand('4222222222222')).toBe('VISA');
    expect(detectBrand('4222222222222222222')).toBe('VISA');
    expect(detectBrand('422222222222222')).toBeNull();
  });

  it('accepts the first and last MasterCard prefixes of each range', () => {
    expect(detectBrand('5100000000000000')).toBe('MASTERCARD');
    expect(detectBrand('5500000000000000')).toBe('MASTERCARD');
    expect(detectBrand('2221000000000000')).toBe('MASTERCARD');
    expect(detectBrand('2720000000000000')).toBe('MASTERCARD');
  });

  it('rejects numbers just outside the MasterCard prefix ranges', () => {
    expect(detectBrand('5600000000000000')).toBeNull();
    expect(detectBrand('2220000000000000')).toBeNull();
    expect(detectBrand('2721000000000000')).toBeNull();
  });

  it('rejects MasterCard prefixes with a length other than 16', () => {
    expect(detectBrand('555555555555444')).toBeNull();
  });

  it('returns null for empty input and for non-digit characters', () => {
    expect(detectBrand('')).toBeNull();
    expect(detectBrand('4242 4242 4242 4242')).toBeNull();
    expect(detectBrand('4a42')).toBeNull();
  });
});
