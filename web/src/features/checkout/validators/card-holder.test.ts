import { isValidCardHolder } from './card-holder';

describe('isValidCardHolder', () => {
  it('rejects the empty string', () => {
    expect(isValidCardHolder('')).toBe(false);
  });

  it('rejects 4 characters and accepts 5 at the lower boundary', () => {
    expect(isValidCardHolder('Ana ')).toBe(false);
    expect(isValidCardHolder('Ana P')).toBe(true);
  });

  it('accepts 50 characters and rejects 51 at the upper boundary', () => {
    const fifty = `${'A'.repeat(49)}B`;
    expect(fifty).toHaveLength(50);
    expect(isValidCardHolder(fifty)).toBe(true);
    expect(isValidCardHolder(`${fifty}C`)).toBe(false);
  });

  it('accepts accents and ñ in the holder name', () => {
    expect(isValidCardHolder('José Muñoz Peña')).toBe(true);
    expect(isValidCardHolder('ÁNGELA ÑÚÑEZ')).toBe(true);
  });

  it('counts accented letters as one character each', () => {
    const fiftyAccented = 'ñ'.repeat(50);
    expect(isValidCardHolder(fiftyAccented)).toBe(true);
    expect(isValidCardHolder(`${fiftyAccented}ñ`)).toBe(false);
  });

  it('rejects digits, punctuation and symbols', () => {
    expect(isValidCardHolder('Juan 123')).toBe(false);
    expect(isValidCardHolder('Juan-Pablo')).toBe(false);
    expect(isValidCardHolder("O'Brien")).toBe(false);
  });

  it('rejects tabs and other whitespace that is not a space', () => {
    expect(isValidCardHolder('Juan\tPérez')).toBe(false);
  });
});
