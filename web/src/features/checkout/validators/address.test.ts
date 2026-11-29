import {
  isValidAddressLine1,
  isValidAddressLine2,
  isValidCity,
  isValidPostalCode,
} from './address';

describe('isValidAddressLine1', () => {
  it('rejects 4 characters and accepts 5 at the lower boundary', () => {
    expect(isValidAddressLine1('Cl 1')).toBe(false);
    expect(isValidAddressLine1('Cll 1')).toBe(true);
  });

  it('accepts 120 characters and rejects 121 at the upper boundary', () => {
    expect(isValidAddressLine1('A'.repeat(120))).toBe(true);
    expect(isValidAddressLine1('A'.repeat(121))).toBe(false);
  });
});

describe('isValidAddressLine2', () => {
  it('accepts the empty string because the line is optional', () => {
    expect(isValidAddressLine2('')).toBe(true);
  });

  it('accepts 60 characters and rejects 61 at the upper boundary', () => {
    expect(isValidAddressLine2('B'.repeat(60))).toBe(true);
    expect(isValidAddressLine2('B'.repeat(61))).toBe(false);
  });
});

describe('isValidCity', () => {
  it('rejects 1 character and accepts 2 at the lower boundary', () => {
    expect(isValidCity('B')).toBe(false);
    expect(isValidCity('Cali')).toBe(true);
    expect(isValidCity('Ib')).toBe(true);
  });

  it('accepts 60 characters and rejects 61 at the upper boundary', () => {
    expect(isValidCity('C'.repeat(60))).toBe(true);
    expect(isValidCity('C'.repeat(61))).toBe(false);
  });

  it('rejects the empty string', () => {
    expect(isValidCity('')).toBe(false);
  });
});

describe('isValidPostalCode', () => {
  it('accepts the empty string because the postal code is optional', () => {
    expect(isValidPostalCode('')).toBe(true);
  });

  it('accepts exactly 6 digits', () => {
    expect(isValidPostalCode('110111')).toBe(true);
  });

  it('rejects 5 and 7 digits, and letters', () => {
    expect(isValidPostalCode('11011')).toBe(false);
    expect(isValidPostalCode('1101111')).toBe(false);
    expect(isValidPostalCode('11011A')).toBe(false);
  });
});
