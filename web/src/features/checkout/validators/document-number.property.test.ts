import fc from 'fast-check';
import type { DocumentType } from '../../../shared/api/types';
import { isValidDocumentNumber } from './document-number';

// Feature: checkout-web, Property 7: Document number validator depends only on the paired document type
// Oracle written from Requirement 7.3 to 7.5, independent of the implementation's regex table.
const expectedDocument = (type: DocumentType, value: string): boolean => {
  const digitsOnly = /^[0-9]+$/.test(value);
  const alphanumeric = /^[A-Za-z0-9]+$/.test(value);
  const length = value.length;
  switch (type) {
    case 'CC':
    case 'CE':
      return digitsOnly && length >= 6 && length <= 10;
    case 'NIT':
      return digitsOnly && length >= 9 && length <= 10;
    case 'PP':
      return alphanumeric && length >= 6 && length <= 12;
  }
};

const documentType = fc.constantFrom<DocumentType>('CC', 'CE', 'NIT', 'PP');

const documentCandidate = fc.oneof(
  fc.stringMatching(/^[0-9]{0,14}$/),
  fc.stringMatching(/^[A-Za-z0-9]{0,14}$/),
  fc.stringMatching(/^[A-Za-z0-9 .-]{0,14}$/),
  fc.string({ maxLength: 14 }),
);

describe('Feature: checkout-web, Property 7: Document number validator depends only on the paired document type', () => {
  it('returns true exactly when the value matches the rule of the given type', () => {
    fc.assert(
      fc.property(documentType, documentCandidate, (type, value) => {
        expect(isValidDocumentNumber(type, value)).toBe(expectedDocument(type, value));
      }),
      { numRuns: 100 },
    );
  });

  it('judges a value by its own type only, not by what another type would accept', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[0-9]{9,10}$/), (value) => {
        expect(isValidDocumentNumber('NIT', value)).toBe(true);
        expect(isValidDocumentNumber('CC', value)).toBe(value.length <= 10);
        expect(isValidDocumentNumber('PP', value)).toBe(value.length <= 12);
      }),
      { numRuns: 100 },
    );
  });
});
