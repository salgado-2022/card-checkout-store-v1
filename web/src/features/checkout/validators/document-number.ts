import type { DocumentType } from '../../../shared/api/types';

const DOCUMENT_PATTERNS: Readonly<Record<DocumentType, RegExp>> = {
  CC: /^\d{6,10}$/,
  CE: /^\d{6,10}$/,
  NIT: /^\d{9,10}$/,
  PP: /^[A-Za-z0-9]{6,12}$/,
};

// Checks a document number against the rule of its own document type only. CC and CE accept 6 to
// 10 digits, NIT accepts 9 to 10 digits, and PP accepts 6 to 12 ASCII letters or digits.
export function isValidDocumentNumber(type: DocumentType, value: string): boolean {
  return DOCUMENT_PATTERNS[type].test(value);
}
