import { isValidEmail, isValidFullName, isValidPhone } from './contact';

describe('isValidFullName', () => {
  it('rejects 2 characters and accepts 3 at the lower boundary', () => {
    expect(isValidFullName('Al')).toBe(false);
    expect(isValidFullName('Ana')).toBe(true);
  });

  it('accepts 80 characters and rejects 81 at the upper boundary', () => {
    expect(isValidFullName('A'.repeat(80))).toBe(true);
    expect(isValidFullName('A'.repeat(81))).toBe(false);
  });

  it('accepts accented names and counts each accented letter as one character', () => {
    expect(isValidFullName('Ñúñez')).toBe(true);
    expect(isValidFullName('ñ'.repeat(3))).toBe(true);
  });
});

describe('isValidEmail', () => {
  it('accepts a common email format', () => {
    expect(isValidEmail('cliente@example.com')).toBe(true);
    expect(isValidEmail('nombre.apellido+tag@mail.co')).toBe(true);
  });

  it('rejects values without an @, without a domain or without a top-level domain', () => {
    expect(isValidEmail('cliente.example.com')).toBe(false);
    expect(isValidEmail('cliente@')).toBe(false);
    expect(isValidEmail('cliente@example')).toBe(false);
    expect(isValidEmail('cliente@example.c')).toBe(false);
  });

  it('rejects spaces and empty values', () => {
    expect(isValidEmail('')).toBe(false);
    expect(isValidEmail('cli ente@example.com')).toBe(false);
  });

  it('accepts a 120-character email and rejects 121 characters', () => {
    const local = 'a'.repeat(120 - '@example.com'.length);
    const email120 = `${local}@example.com`;
    expect(email120).toHaveLength(120);
    expect(isValidEmail(email120)).toBe(true);
    expect(isValidEmail(`${local}a@example.com`)).toBe(false);
  });
});

describe('isValidPhone', () => {
  it('accepts 10 digits starting with 3', () => {
    expect(isValidPhone('3001234567')).toBe(true);
  });

  it('rejects 9 and 11 digits', () => {
    expect(isValidPhone('300123456')).toBe(false);
    expect(isValidPhone('30012345678')).toBe(false);
  });

  it('rejects numbers that do not start with 3', () => {
    expect(isValidPhone('6011234567')).toBe(false);
  });

  it('rejects spaces, signs and letters', () => {
    expect(isValidPhone('300 123 4567')).toBe(false);
    expect(isValidPhone('+573001234567')).toBe(false);
    expect(isValidPhone('300123456a')).toBe(false);
  });
});
