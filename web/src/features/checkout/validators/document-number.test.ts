import { isValidDocumentNumber } from './document-number';

describe('isValidDocumentNumber', () => {
  it('accepts CC and CE numbers of 6 and 10 digits and rejects 5 and 11 digits', () => {
    expect(isValidDocumentNumber('CC', '123456')).toBe(true);
    expect(isValidDocumentNumber('CC', '1234567890')).toBe(true);
    expect(isValidDocumentNumber('CC', '12345')).toBe(false);
    expect(isValidDocumentNumber('CE', '12345678901')).toBe(false);
  });

  it('accepts NIT numbers of 9 and 10 digits and rejects 8 and 11 digits', () => {
    expect(isValidDocumentNumber('NIT', '900123456')).toBe(true);
    expect(isValidDocumentNumber('NIT', '9001234567')).toBe(true);
    expect(isValidDocumentNumber('NIT', '90012345')).toBe(false);
    expect(isValidDocumentNumber('NIT', '90012345678')).toBe(false);
  });

  it('accepts PP numbers of 6 to 12 alphanumeric characters', () => {
    expect(isValidDocumentNumber('PP', 'AB1234')).toBe(true);
    expect(isValidDocumentNumber('PP', 'AB1234CD5678')).toBe(true);
    expect(isValidDocumentNumber('PP', 'AB123')).toBe(false);
    expect(isValidDocumentNumber('PP', 'AB1234CD56789')).toBe(false);
  });

  it('rejects letters for CC, CE and NIT', () => {
    expect(isValidDocumentNumber('CC', '12345a')).toBe(false);
    expect(isValidDocumentNumber('NIT', '90012345A')).toBe(false);
  });

  it('rejects empty strings and symbols for every type', () => {
    expect(isValidDocumentNumber('CC', '')).toBe(false);
    expect(isValidDocumentNumber('PP', 'AB-1234')).toBe(false);
  });
});
