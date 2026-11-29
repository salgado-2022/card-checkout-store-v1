import { combineReducers, configureStore } from '@reduxjs/toolkit';
import {
  checkoutReducer,
  setStep,
  updateCustomerField,
  updateDeliveryField,
  submitSucceeded,
  closeCardModal,
} from '../../features/checkout/checkout-slice';
import {
  productReducer,
  productsLoaded,
  selectProduct,
  setQuantity,
} from '../../features/product/product-slice';
import { transactionReducer } from '../../features/transaction/transaction-slice';
import { clearCheckout, paySucceeded } from '../session-actions';
import { createPersistenceMiddleware, getBrowserStorage } from './persistence-middleware';
import { createMemoryStorage, NOW, type MemoryStorage } from './snapshot-fixtures';
import type { PersistableState } from './snapshot';
import { CHECKOUT_STORAGE_KEY, parseSnapshot } from './storage-schema';

const rootReducer = combineReducers({
  product: productReducer,
  checkout: checkoutReducer,
  transaction: transactionReducer,
});

function buildStore(storage: MemoryStorage | null, preloadedState?: Partial<PersistableState>) {
  return configureStore({
    reducer: rootReducer,
    preloadedState,
    middleware: (getDefault) =>
      getDefault().concat(createPersistenceMiddleware(storage, () => NOW)),
  });
}

function stored(storage: MemoryStorage): unknown {
  const text = storage.getItem(CHECKOUT_STORAGE_KEY);
  return text === null ? null : JSON.parse(text);
}

const product = {
  id: 'prod_test_fake',
  sku: 'sku-1',
  name: 'Product',
  description: 'Fake',
  imageUrl: '/images/sku-1.webp',
  priceInCents: 12_000_000,
  currency: 'COP',
  stock: 9,
};

describe('persistence middleware', () => {
  it('writes the whitelisted snapshot under checkout:v1 after a state change', () => {
    const storage = createMemoryStorage();
    const store = buildStore(storage);
    store.dispatch(productsLoaded([product]));
    store.dispatch(selectProduct('prod_test_fake'));
    store.dispatch(setQuantity(3));
    const snapshot = parseSnapshot(stored(storage));
    expect(snapshot).toMatchObject({
      version: 1,
      step: 1,
      productId: 'prod_test_fake',
      quantity: 3,
      savedAt: NOW,
    });
  });

  it('writes only the key checkout:v1', () => {
    const storage = createMemoryStorage();
    const store = buildStore(storage);
    store.dispatch(selectProduct('prod_test_fake'));
    store.dispatch(clearCheckout());
    for (const [key] of (storage.setItem as jest.Mock).mock.calls) {
      expect(key).toBe('checkout:v1');
    }
    for (const [key] of (storage.removeItem as jest.Mock).mock.calls) {
      expect(key).toBe('checkout:v1');
    }
    expect(storage.entries.size).toBeLessThanOrEqual(1);
  });

  it('persists the transaction id after a successful payment', () => {
    const storage = createMemoryStorage();
    const store = buildStore(storage);
    store.dispatch(selectProduct('prod_test_fake'));
    store.dispatch(
      paySucceeded({
        id: 'txn_test_fake',
        reference: 'ORD-TEST',
        status: 'PENDING',
        amounts: {
          currency: 'COP',
          subtotalInCents: 1,
          baseFeeInCents: 1,
          deliveryFeeInCents: 1,
          totalInCents: 3,
        },
        deliveryId: 'del_test_fake',
        card: { brand: 'VISA', lastFour: '4242' },
        createdAt: '2026-11-27T10:00:00.000Z',
      }),
    );
    expect(parseSnapshot(stored(storage))).toMatchObject({
      step: 4,
      transactionId: 'txn_test_fake',
    });
  });

  it('does not rewrite the entry when an action changes nothing persisted', () => {
    const storage = createMemoryStorage();
    const store = buildStore(storage);
    store.dispatch(selectProduct('prod_test_fake'));
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    store.dispatch(productsLoaded([product]));
    store.dispatch(selectProduct('prod_test_fake'));
    expect(storage.setItem).toHaveBeenCalledTimes(1);
  });

  it('writes nothing for a store that starts empty and stays empty', () => {
    const storage = createMemoryStorage();
    const store = buildStore(storage);
    store.dispatch(productsLoaded([product]));
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(storage.removeItem).not.toHaveBeenCalled();
  });

  it('removes the entry when the snapshot becomes empty', () => {
    const storage = createMemoryStorage();
    const store = buildStore(storage);
    store.dispatch(selectProduct('prod_test_fake'));
    expect(storage.entries.has(CHECKOUT_STORAGE_KEY)).toBe(true);
    store.dispatch(clearCheckout());
    expect(storage.removeItem).toHaveBeenCalledWith(CHECKOUT_STORAGE_KEY);
    expect(storage.entries.has(CHECKOUT_STORAGE_KEY)).toBe(false);
  });

  it('removes the entry when the drafts are typed and then cleared', () => {
    const storage = createMemoryStorage();
    const store = buildStore(storage);
    store.dispatch(updateCustomerField({ field: 'fullName', value: 'Ana' }));
    store.dispatch(updateDeliveryField({ field: 'addressLine2', value: 'Apto' }));
    expect(storage.entries.has(CHECKOUT_STORAGE_KEY)).toBe(true);
    store.dispatch(updateCustomerField({ field: 'fullName', value: '' }));
    store.dispatch(updateDeliveryField({ field: 'addressLine2', value: '' }));
    expect(storage.entries.has(CHECKOUT_STORAGE_KEY)).toBe(false);
  });

  it('treats an empty optional postal code as an untouched draft', () => {
    const storage = createMemoryStorage();
    const store = buildStore(storage);
    store.dispatch(updateDeliveryField({ field: 'postalCode', value: '110111' }));
    store.dispatch(updateDeliveryField({ field: 'postalCode', value: '' }));
    expect(storage.entries.has(CHECKOUT_STORAGE_KEY)).toBe(false);
  });

  it.each([
    ['customer', () => updateCustomerField({ field: 'documentType', value: 'CE' })],
    ['step', () => setStep(2)],
  ])('keeps an entry when only the %s differs from the initial state', (_name, action) => {
    const storage = createMemoryStorage();
    const store = buildStore(storage);
    store.dispatch(action());
    expect(storage.entries.has(CHECKOUT_STORAGE_KEY)).toBe(true);
  });

  it.each([
    ['phone', () => updateCustomerField({ field: 'phone', value: '3' })],
    ['email', () => updateCustomerField({ field: 'email', value: 'a' })],
    ['document number', () => updateCustomerField({ field: 'documentNumber', value: '1' })],
    ['recipient', () => updateDeliveryField({ field: 'recipientName', value: 'A' })],
    ['delivery phone', () => updateDeliveryField({ field: 'phone', value: '3' })],
    ['address', () => updateDeliveryField({ field: 'addressLine1', value: 'A' })],
    ['city', () => updateDeliveryField({ field: 'city', value: 'A' })],
    ['department', () => updateDeliveryField({ field: 'department', value: 'A' })],
  ])('keeps an entry when only the %s draft is filled', (_name, action) => {
    const storage = createMemoryStorage();
    const store = buildStore(storage);
    store.dispatch(action());
    expect(storage.entries.has(CHECKOUT_STORAGE_KEY)).toBe(true);
  });

  it('stores the card summary but never the token, tokens, fees, customer id or installments', () => {
    const storage = createMemoryStorage();
    const store = buildStore(storage);
    store.dispatch(selectProduct('prod_test_fake'));
    store.dispatch(setStep(2));
    store.dispatch(
      submitSucceeded({
        cardToken: 'tok_test_fake',
        acceptanceTokens: {
          acceptanceToken: { token: 'acc_test_fake', permalink: 'https://example.test/a' },
          acceptPersonalAuth: { token: 'auth_test_fake', permalink: 'https://example.test/b' },
        },
        fees: { currency: 'COP', baseFeeInCents: 1, deliveryFeeInCents: 1 },
        customerId: 'cus_test_fake',
        cardSummary: { brand: 'MASTERCARD', lastFour: '4444' },
        installments: 12,
      }),
    );
    const text = storage.getItem(CHECKOUT_STORAGE_KEY) ?? '';
    expect(parseSnapshot(JSON.parse(text))).toMatchObject({
      step: 3,
      cardSummary: { brand: 'MASTERCARD', lastFour: '4444' },
    });
    for (const secret of [
      'tok_test_fake',
      'acc_test_fake',
      'auth_test_fake',
      'cus_test_fake',
      'installments',
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it('keeps working when setItem throws and tries again on the next change', () => {
    const storage = createMemoryStorage();
    const setItem = storage.setItem as jest.Mock;
    setItem.mockImplementationOnce(() => {
      throw new Error('quota');
    });
    const store = buildStore(storage);
    expect(() => store.dispatch(selectProduct('prod_test_fake'))).not.toThrow();
    expect(store.getState().product.selectedProductId).toBe('prod_test_fake');
    expect(storage.entries.has(CHECKOUT_STORAGE_KEY)).toBe(false);
    store.dispatch(closeCardModal());
    expect(storage.entries.has(CHECKOUT_STORAGE_KEY)).toBe(true);
  });

  it('keeps working when removeItem throws', () => {
    const storage = createMemoryStorage();
    const store = buildStore(storage);
    store.dispatch(selectProduct('prod_test_fake'));
    (storage.removeItem as jest.Mock).mockImplementation(() => {
      throw new Error('denied');
    });
    expect(() => store.dispatch(clearCheckout())).not.toThrow();
    expect(store.getState().product.selectedProductId).toBeNull();
  });

  it('does nothing without storage', () => {
    const store = buildStore(null);
    expect(() => store.dispatch(selectProduct('prod_test_fake'))).not.toThrow();
    expect(store.getState().product.selectedProductId).toBe('prod_test_fake');
  });

  it('uses Date.now by default', () => {
    const storage = createMemoryStorage();
    const store = configureStore({
      reducer: rootReducer,
      middleware: (getDefault) => getDefault().concat(createPersistenceMiddleware(storage)),
    });
    const before = Date.now();
    store.dispatch(selectProduct('prod_test_fake'));
    const snapshot = parseSnapshot(stored(storage));
    expect(snapshot?.savedAt).toBeGreaterThanOrEqual(before);
  });
});

describe('getBrowserStorage', () => {
  it('returns localStorage', () => {
    expect(getBrowserStorage()).toBe(window.localStorage);
  });

  it('returns null when reading localStorage throws', () => {
    const spy = jest.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(getBrowserStorage()).toBeNull();
    spy.mockRestore();
  });
});
