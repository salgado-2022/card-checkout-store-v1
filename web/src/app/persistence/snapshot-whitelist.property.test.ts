import fc from 'fast-check';
import {
  closeCardModal,
  confirmSelection,
  openEditFromSummary,
  setStep,
  submitFailed,
  submitStarted,
  submitSucceeded,
  updateCustomerField,
  updateDeliveryField,
  type CheckoutStep,
} from '../../features/checkout/checkout-slice';
import { productsLoaded, selectProduct, setQuantity } from '../../features/product/product-slice';
import {
  attemptReset,
  attemptStarted,
  payFailed,
  payStarted,
  pollSettled,
  pollStarted,
  pollTicked,
} from '../../features/transaction/transaction-slice';
import type {
  CreateTransactionBody,
  DocumentType,
  TransactionDetailResponse,
  TransactionResponse,
} from '../../shared/api/types';
import {
  clearCheckout,
  payStuck,
  paySucceeded,
  restartAfterProviderError,
  restartAfterResult,
} from '../session-actions';
import { createAppStore } from '../store';
import { toSnapshot } from './snapshot';
import { NOW } from './snapshot-fixtures';
import { CHECKOUT_STORAGE_KEY, parseSnapshot } from './storage-schema';

// Feature: checkout-web, Property 14: The persisted snapshot never contains card data and always contains exactly the whitelisted fields

const WHITELISTED_KEYS = [
  'cardSummary',
  'customer',
  'delivery',
  'productId',
  'quantity',
  'savedAt',
  'step',
  'transactionId',
  'version',
];
const FORBIDDEN_KEYS = [
  'number',
  'cvc',
  'expiry',
  'holder',
  'cardToken',
  'acceptanceTokens',
  'attempt',
  'customerId',
  'fees',
  'installments',
  'submit',
  'pay',
  'pollState',
];
// Values that exist only in memory-only fields. They must never appear in the stored text.
const MEMORY_ONLY_VALUES = [
  'tok_test_fake',
  'acc_test_fake',
  'auth_test_fake',
  'cus_test_fake',
  'idem_test_fake',
];

const cardLike = fc.oneof(
  fc.stringMatching(/^[0-9]{16}$/),
  fc.stringMatching(/^[0-9]{3}$/),
  fc.stringMatching(/^[0-9]{2}\/[0-9]{2}$/),
  fc.constantFrom('4242 4242 4242 4242', 'tok_free_text', 'cvc 123'),
);
// Card-like strings go only into the free-text fields the whitelist allows.
const freeText = fc.oneof(cardLike, fc.string({ maxLength: 60 }));

const productId = fc.constantFrom('prod_a', 'prod_b');
const brand = fc.constantFrom('VISA' as const, 'MASTERCARD' as const);
const documentType = fc.constantFrom<DocumentType>('CC', 'CE', 'NIT', 'PP');

const product = (id: string, stock: number) => ({
  id,
  sku: `sku-${id}`,
  name: id,
  description: 'Fake product',
  imageUrl: `/images/${id}.webp`,
  priceInCents: 12_000_000,
  currency: 'COP',
  stock,
});

const body: CreateTransactionBody = {
  productId: 'prod_a',
  quantity: 1,
  customerId: 'cus_test_fake',
  delivery: {
    recipientName: 'Ana Perez',
    phone: '3001234567',
    addressLine1: 'Calle 1',
    city: 'Cali',
    department: 'Valle del Cauca',
  },
  payment: { cardToken: 'tok_test_fake', installments: 1, brand: 'VISA', lastFour: '4242' },
  acceptanceToken: 'acc_test_fake',
  acceptPersonalAuth: 'auth_test_fake',
};
const amounts = {
  currency: 'COP',
  subtotalInCents: 1,
  baseFeeInCents: 1,
  deliveryFeeInCents: 1,
  totalInCents: 3,
};
const detail = (id: string): TransactionDetailResponse => ({
  id,
  reference: 'ORD-TEST',
  status: 'APPROVED',
  amounts,
  deliveryId: 'del_test_fake',
  card: { brand: 'VISA', lastFour: '4242' },
  productId: 'prod_a',
  quantity: 1,
  installments: 1,
  createdAt: '2026-11-27T10:00:00.000Z',
  updatedAt: '2026-11-27T10:00:05.000Z',
});
const created = (id: string): TransactionResponse => ({
  id,
  reference: 'ORD-TEST',
  status: 'PENDING',
  amounts,
  deliveryId: 'del_test_fake',
  card: { brand: 'VISA', lastFour: '4242' },
  createdAt: '2026-11-27T10:00:00.000Z',
});

const customerField = fc.oneof(
  fc.record({ field: fc.constant('fullName' as const), value: freeText }),
  fc.record({ field: fc.constant('email' as const), value: freeText }),
  fc.record({ field: fc.constant('phone' as const), value: freeText }),
  fc.record({ field: fc.constant('documentNumber' as const), value: freeText }),
  fc.record({ field: fc.constant('documentType' as const), value: documentType }),
);
const deliveryField = fc.record({
  field: fc.constantFrom(
    'recipientName' as const,
    'phone' as const,
    'addressLine1' as const,
    'addressLine2' as const,
    'city' as const,
    'department' as const,
    'postalCode' as const,
  ),
  value: freeText,
});

const action = fc.oneof(
  fc.constantFrom(
    productsLoaded([product('prod_a', 9), product('prod_b', 3)]),
    confirmSelection(),
    submitStarted(),
    submitFailed('provider-rejected'),
    openEditFromSummary(),
    closeCardModal(),
    attemptStarted({ key: 'idem_test_fake', body }),
    attemptReset(),
    payStarted(),
    payFailed('provider-error'),
    payStuck(),
    pollStarted(),
    pollSettled({ outcome: 'stuck' }),
    restartAfterResult(),
    restartAfterProviderError(),
    clearCheckout(),
  ),
  productId.map((id) => selectProduct(id)),
  fc.integer({ min: -2, max: 9 }).map((quantity) => setQuantity(quantity)),
  fc.constantFrom<CheckoutStep>(1, 2, 3, 4).map((step) => setStep(step)),
  customerField.map((update) => updateCustomerField(update)),
  deliveryField.map((update) => updateDeliveryField(update)),
  fc
    .record({
      brand,
      lastFour: fc.stringMatching(/^[0-9]{4}$/),
      installments: fc.integer({ min: 1, max: 36 }),
    })
    .map(({ brand: cardBrand, lastFour, installments }) =>
      submitSucceeded({
        cardToken: 'tok_test_fake',
        acceptanceTokens: {
          acceptanceToken: { token: 'acc_test_fake', permalink: 'https://example.test/a' },
          acceptPersonalAuth: { token: 'auth_test_fake', permalink: 'https://example.test/b' },
        },
        fees: { currency: 'COP', baseFeeInCents: 300_000, deliveryFeeInCents: 800_000 },
        customerId: 'cus_test_fake',
        cardSummary: { brand: cardBrand, lastFour },
        installments,
      }),
    ),
  fc
    .stringMatching(/^[a-z0-9]{6,12}$/)
    .chain((id) =>
      fc.constantFrom(
        paySucceeded(created(id)),
        pollTicked(detail(id)),
        pollSettled({ outcome: 'final', detail: detail(id) }),
      ),
    ),
);

function collectKeys(value: unknown, keys: string[] = []): string[] {
  if (Array.isArray(value)) {
    value.forEach((item) => collectKeys(item, keys));
  } else if (typeof value === 'object' && value !== null) {
    for (const [key, child] of Object.entries(value)) {
      keys.push(key);
      collectKeys(child, keys);
    }
  }
  return keys;
}

describe('Property 14: snapshot whitelist', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('keeps card data and memory-only fields out of the snapshot and the stored text', () => {
    fc.assert(
      fc.property(fc.array(action, { maxLength: 40 }), (actions) => {
        window.localStorage.clear();
        const store = createAppStore();
        actions.forEach((item) => store.dispatch(item));

        const snapshot = toSnapshot(store.getState(), NOW);
        const text = JSON.stringify(snapshot);

        expect(Object.keys(snapshot).sort()).toEqual(WHITELISTED_KEYS);
        const keys = collectKeys(snapshot);
        for (const forbidden of FORBIDDEN_KEYS) {
          expect(keys).not.toContain(forbidden);
        }
        for (const value of MEMORY_ONLY_VALUES) {
          expect(text).not.toContain(value);
        }
        // The schema accepts exactly what the whitelist emits.
        expect(parseSnapshot(JSON.parse(text))).toEqual(snapshot);

        const stored = window.localStorage.getItem(CHECKOUT_STORAGE_KEY);
        if (stored !== null) {
          const parsed = parseSnapshot(JSON.parse(stored));
          expect(parsed).not.toBeNull();
          expect(Object.keys(parsed ?? {}).sort()).toEqual(WHITELISTED_KEYS);
          for (const value of MEMORY_ONLY_VALUES) {
            expect(stored).not.toContain(value);
          }
        }
      }),
      { numRuns: 200 },
    );
  });
});
