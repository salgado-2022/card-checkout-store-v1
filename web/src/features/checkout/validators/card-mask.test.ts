import {
  brandLabel,
  cardDigits,
  groupCardNumber,
  lastFourDigits,
  maskedCardLabel,
} from './card-mask';

describe('groupCardNumber', () => {
  it('groups the digits in blocks of 4 while typing', () => {
    expect(groupCardNumber('4')).toBe('4');
    expect(groupCardNumber('4242')).toBe('4242');
    expect(groupCardNumber('42424')).toBe('4242 4');
    expect(groupCardNumber('4242424242424242')).toBe('4242 4242 4242 4242');
  });

  it('ignores spaces and other non-digit characters typed by the user', () => {
    expect(groupCardNumber('4242 4242 42')).toBe('4242 4242 42');
    expect(groupCardNumber('42-42a42')).toBe('4242 42');
  });

  it('never adds a trailing space and caps the result at 19 digits', () => {
    expect(groupCardNumber('4242')).not.toMatch(/ $/);
    expect(groupCardNumber('42424242424242424242424')).toBe('4242 4242 4242 4242 424');
  });
});

describe('cardDigits', () => {
  it('returns only the digits, capped at 19', () => {
    expect(cardDigits('4a2 4b2')).toBe('4242');
    expect(cardDigits('1'.repeat(25))).toHaveLength(19);
    expect(cardDigits('')).toBe('');
  });
});

describe('lastFourDigits', () => {
  it('returns the last four digits of the card number', () => {
    expect(lastFourDigits('4242 4242 4242 4242')).toBe('4242');
    expect(lastFourDigits('5555 5555 5555 4444')).toBe('4444');
  });

  it('returns fewer than four digits when the input is shorter', () => {
    expect(lastFourDigits('42')).toBe('42');
    expect(lastFourDigits('')).toBe('');
  });
});

describe('brandLabel and maskedCardLabel', () => {
  it('uses the display names for each brand', () => {
    expect(brandLabel('VISA')).toBe('VISA');
    expect(brandLabel('MASTERCARD')).toBe('MasterCard');
  });

  it('builds the masked card summary with four bullets and the last four digits', () => {
    expect(maskedCardLabel('VISA', '4242')).toBe('VISA •••• 4242');
    expect(maskedCardLabel('MASTERCARD', '4444')).toBe('MasterCard •••• 4444');
  });
});
