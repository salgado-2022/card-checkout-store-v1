import type { CardBrand, CustomerDraft, DeliveryDraft, DocumentType } from '../../shared/api/types';

export const CHECKOUT_STORAGE_KEY = 'checkout:v1';
// An entry aged exactly 24 hours is already expired.
export const SNAPSHOT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export const MAX_DRAFT_LENGTH = 200;

export interface PersistedCardSummary {
  readonly brand: CardBrand;
  readonly lastFour: string;
}

// The whole whitelist of what reaches `localStorage`. Card data, the Card_Token, the Acceptance_Tokens,
// fees, the customer id, installments and the Payment_Attempt are deliberately absent.
export interface PersistedSnapshotV1 {
  readonly version: 1;
  readonly step: 1 | 2 | 3 | 4;
  readonly productId: string | null;
  readonly quantity: number;
  readonly customer: CustomerDraft;
  readonly delivery: DeliveryDraft;
  readonly cardSummary: PersistedCardSummary | null;
  readonly transactionId: string | null;
  readonly savedAt: number;
}

const DOCUMENT_TYPES: readonly DocumentType[] = ['CC', 'CE', 'NIT', 'PP'];
const CARD_BRANDS: readonly CardBrand[] = ['VISA', 'MASTERCARD'];
const STEPS: readonly number[] = [1, 2, 3, 4];
const LAST_FOUR = /^\d{4}$/;

const ROOT_KEYS = [
  'version',
  'step',
  'productId',
  'quantity',
  'customer',
  'delivery',
  'cardSummary',
  'transactionId',
  'savedAt',
] as const;
const CUSTOMER_KEYS = ['fullName', 'email', 'phone', 'documentType', 'documentNumber'] as const;
const DELIVERY_REQUIRED_KEYS = [
  'recipientName',
  'phone',
  'addressLine1',
  'city',
  'department',
] as const;
const DELIVERY_OPTIONAL_KEYS = ['addressLine2', 'postalCode'] as const;
const CARD_SUMMARY_KEYS = ['brand', 'lastFour'] as const;

type PlainObject = Record<string, unknown>;

function isPlainObject(value: unknown): value is PlainObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

// True when the object has every required key and no key outside required + optional.
function hasExactKeys(
  value: PlainObject,
  required: readonly string[],
  optional: readonly string[] = [],
): boolean {
  const keys = Object.keys(value);
  return (
    required.every((key) => Object.hasOwn(value, key)) &&
    keys.every((key) => required.includes(key) || optional.includes(key))
  );
}

function isDraftText(value: unknown): value is string {
  return typeof value === 'string' && value.length <= MAX_DRAFT_LENGTH;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function parseCustomer(raw: unknown): CustomerDraft | null {
  if (!isPlainObject(raw) || !hasExactKeys(raw, CUSTOMER_KEYS)) {
    return null;
  }
  const { fullName, email, phone, documentType, documentNumber } = raw;
  if (
    !isDraftText(fullName) ||
    !isDraftText(email) ||
    !isDraftText(phone) ||
    !isDraftText(documentNumber) ||
    !DOCUMENT_TYPES.includes(documentType as DocumentType)
  ) {
    return null;
  }
  return { fullName, email, phone, documentType: documentType as DocumentType, documentNumber };
}

function parseDelivery(raw: unknown): DeliveryDraft | null {
  if (!isPlainObject(raw) || !hasExactKeys(raw, DELIVERY_REQUIRED_KEYS, DELIVERY_OPTIONAL_KEYS)) {
    return null;
  }
  const { recipientName, phone, addressLine1, addressLine2, city, department, postalCode } = raw;
  if (
    !isDraftText(recipientName) ||
    !isDraftText(phone) ||
    !isDraftText(addressLine1) ||
    !isDraftText(city) ||
    !isDraftText(department)
  ) {
    return null;
  }
  if (Object.hasOwn(raw, 'addressLine2') && !isDraftText(addressLine2)) {
    return null;
  }
  if (Object.hasOwn(raw, 'postalCode') && !isDraftText(postalCode)) {
    return null;
  }
  return {
    recipientName,
    phone,
    addressLine1,
    city,
    department,
    ...(typeof addressLine2 === 'string' ? { addressLine2 } : {}),
    ...(typeof postalCode === 'string' ? { postalCode } : {}),
  };
}

function parseCardSummary(raw: unknown): PersistedCardSummary | null | undefined {
  if (raw === null) {
    return null;
  }
  if (!isPlainObject(raw) || !hasExactKeys(raw, CARD_SUMMARY_KEYS)) {
    return undefined;
  }
  const { brand, lastFour } = raw;
  if (
    !CARD_BRANDS.includes(brand as CardBrand) ||
    typeof lastFour !== 'string' ||
    !LAST_FOUR.test(lastFour)
  ) {
    return undefined;
  }
  return { brand: brand as CardBrand, lastFour };
}

// Hand-written structural check. It accepts exactly the shape of PersistedSnapshotV1 and nothing
// else, extra keys included, so a stored value can never smuggle an unexpected field into the store.
export function parseSnapshot(raw: unknown): PersistedSnapshotV1 | null {
  if (!isPlainObject(raw) || !hasExactKeys(raw, ROOT_KEYS)) {
    return null;
  }
  const { version, step, productId, quantity, transactionId, savedAt } = raw;
  const customer = parseCustomer(raw.customer);
  const delivery = parseDelivery(raw.delivery);
  const cardSummary = parseCardSummary(raw.cardSummary);
  if (
    version !== 1 ||
    typeof step !== 'number' ||
    !STEPS.includes(step) ||
    (productId !== null && !isNonEmptyString(productId)) ||
    typeof quantity !== 'number' ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > 5 ||
    (transactionId !== null && !isNonEmptyString(transactionId)) ||
    typeof savedAt !== 'number' ||
    !Number.isInteger(savedAt) ||
    savedAt < 0 ||
    customer === null ||
    delivery === null ||
    cardSummary === undefined
  ) {
    return null;
  }
  return {
    version: 1,
    step: step as PersistedSnapshotV1['step'],
    productId,
    quantity,
    customer,
    delivery,
    cardSummary,
    transactionId,
    savedAt,
  };
}
