import { buildSnapshot } from './snapshot-fixtures';
import { parseSnapshot } from './storage-schema';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function omit(value: object, key: string): object {
  return Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));
}

describe('parseSnapshot', () => {
  it('accepts a valid snapshot and returns the same content', () => {
    const snapshot = buildSnapshot({ cardSummary: { brand: 'MASTERCARD', lastFour: '4444' } });
    expect(parseSnapshot(clone(snapshot))).toEqual(snapshot);
  });

  it('accepts null ids, empty drafts and the optional delivery fields', () => {
    const snapshot = buildSnapshot({
      step: 1,
      productId: null,
      delivery: {
        recipientName: '',
        phone: '',
        addressLine1: '',
        addressLine2: 'Apto 4',
        city: '',
        department: '',
        postalCode: '110111',
      },
    });
    expect(parseSnapshot(clone(snapshot))).toEqual(snapshot);
  });

  it.each([null, undefined, 'text', 42, [], [buildSnapshot()]])('rejects %p', (raw) => {
    expect(parseSnapshot(raw)).toBeNull();
  });

  it('rejects an object with a custom prototype', () => {
    class Custom {}
    expect(parseSnapshot(Object.assign(new Custom(), buildSnapshot()))).toBeNull();
  });

  it('rejects an extra key at the root', () => {
    expect(parseSnapshot({ ...buildSnapshot(), cardToken: 'tok_test_fake' })).toBeNull();
  });

  it('rejects an extra key in customer, delivery and cardSummary', () => {
    const base = buildSnapshot({ cardSummary: { brand: 'VISA', lastFour: '4242' } });
    expect(parseSnapshot({ ...base, customer: { ...base.customer, extra: 'x' } })).toBeNull();
    expect(parseSnapshot({ ...base, delivery: { ...base.delivery, extra: 'x' } })).toBeNull();
    expect(
      parseSnapshot({ ...base, cardSummary: { brand: 'VISA', lastFour: '4242', cvc: '123' } }),
    ).toBeNull();
  });

  it('rejects a missing key at every level', () => {
    const base = buildSnapshot({ cardSummary: { brand: 'VISA', lastFour: '4242' } });
    const withoutSavedAt = omit(base, 'savedAt');
    const customerWithoutEmail = omit(base.customer, 'email');
    const deliveryWithoutCity = omit(base.delivery, 'city');
    expect(parseSnapshot(withoutSavedAt)).toBeNull();
    expect(parseSnapshot({ ...base, customer: customerWithoutEmail })).toBeNull();
    expect(parseSnapshot({ ...base, delivery: deliveryWithoutCity })).toBeNull();
    expect(parseSnapshot({ ...base, cardSummary: { brand: 'VISA' } })).toBeNull();
  });

  it.each([
    ['version', { version: 2 }],
    ['step 0', { step: 0 }],
    ['step 5', { step: 5 }],
    ['step as text', { step: '2' }],
    ['empty productId', { productId: '' }],
    ['numeric productId', { productId: 7 }],
    ['quantity 0', { quantity: 0 }],
    ['quantity 6', { quantity: 6 }],
    ['fractional quantity', { quantity: 1.5 }],
    ['quantity as text', { quantity: '2' }],
    ['empty transactionId', { transactionId: '' }],
    ['numeric transactionId', { transactionId: 9 }],
    ['negative savedAt', { savedAt: -1 }],
    ['fractional savedAt', { savedAt: 1.5 }],
    ['savedAt as text', { savedAt: '10' }],
  ])('rejects an invalid %s', (_name, override) => {
    expect(parseSnapshot({ ...buildSnapshot(), ...override })).toBeNull();
  });

  it.each([
    ['unknown brand', { brand: 'AMEX', lastFour: '4242' }],
    ['three digits', { brand: 'VISA', lastFour: '424' }],
    ['five digits', { brand: 'VISA', lastFour: '42424' }],
    ['letters', { brand: 'VISA', lastFour: '42a2' }],
    ['numeric lastFour', { brand: 'VISA', lastFour: 4242 }],
    ['non-object', 'VISA 4242'],
  ])('rejects a card summary with %s', (_name, cardSummary) => {
    expect(parseSnapshot({ ...buildSnapshot(), cardSummary })).toBeNull();
  });

  it('rejects an unknown document type and a draft over 200 characters', () => {
    const base = buildSnapshot();
    expect(
      parseSnapshot({ ...base, customer: { ...base.customer, documentType: 'TI' } }),
    ).toBeNull();
    expect(
      parseSnapshot({ ...base, customer: { ...base.customer, fullName: 'a'.repeat(201) } }),
    ).toBeNull();
    expect(parseSnapshot({ ...base, customer: { ...base.customer, email: 5 } })).toBeNull();
    expect(parseSnapshot({ ...base, customer: 'Ana' })).toBeNull();
  });

  it('accepts a draft of exactly 200 characters', () => {
    const base = buildSnapshot();
    const customer = { ...base.customer, fullName: 'a'.repeat(200) };
    expect(parseSnapshot({ ...base, customer })?.customer.fullName).toHaveLength(200);
  });

  it('rejects invalid delivery values, optional ones included', () => {
    const base = buildSnapshot();
    expect(parseSnapshot({ ...base, delivery: { ...base.delivery, city: 3 } })).toBeNull();
    expect(
      parseSnapshot({ ...base, delivery: { ...base.delivery, department: 'x'.repeat(201) } }),
    ).toBeNull();
    expect(parseSnapshot({ ...base, delivery: { ...base.delivery, addressLine2: 3 } })).toBeNull();
    expect(parseSnapshot({ ...base, delivery: { ...base.delivery, postalCode: null } })).toBeNull();
    expect(parseSnapshot({ ...base, delivery: [] })).toBeNull();
  });
});
