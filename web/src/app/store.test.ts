import { selectProduct } from '../features/product/product-slice';
import { confirmSelection, setStep } from '../features/checkout/checkout-slice';
import { markAppReady, selectAppReady } from './app-slice';
import { restoreSnapshot } from './persistence/restore-snapshot';
import { CHECKOUT_STORAGE_KEY } from './persistence/storage-schema';
import { createAppStore } from './store';
import type { AppConfig } from './config';

describe('app store', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('starts with the app not ready', () => {
    const store = createAppStore();
    expect(selectAppReady(store.getState())).toBe(false);
  });

  it('updates the state when an action is dispatched', () => {
    const store = createAppStore();
    store.dispatch(markAppReady());
    expect(selectAppReady(store.getState())).toBe(true);
  });

  it('keeps separate state for each store instance', () => {
    const first = createAppStore();
    const second = createAppStore();
    first.dispatch(markAppReady());
    expect(selectAppReady(second.getState())).toBe(false);
  });

  it('wires the product, checkout and transaction slices with their initial state', () => {
    const state = createAppStore().getState();
    expect(state.product.selectedProductId).toBeNull();
    expect(state.checkout.step).toBe(1);
    expect(state.transaction.id).toBeNull();
  });

  it('starts from a preloaded state', () => {
    const preloaded = {
      product: {
        items: [],
        status: 'idle' as const,
        error: null,
        selectedProductId: 'prod_test_fake',
        quantity: 2,
      },
    };
    expect(createAppStore(preloaded).getState().product.quantity).toBe(2);
  });

  it('passes the config to thunks as the extra argument', () => {
    const config: AppConfig = {
      apiBase: '/api/v1',
      paymentApiUrl: 'https://payment.example.test',
      paymentPublicKey: 'pub_test_fake',
    };
    const store = createAppStore(undefined, config);
    let received: unknown;
    store.dispatch((_dispatch, _getState, extra) => {
      received = extra;
    });
    expect(received).toBe(config);
  });

  it('persists the step 2 selection made on screen 1', () => {
    const store = createAppStore();
    store.dispatch(selectProduct('prod_test_fake'));
    store.dispatch(confirmSelection());

    const restored = restoreSnapshot(window.localStorage, Date.now());
    expect(restored?.checkout.step).toBe(2);
    expect(restored?.product.selectedProductId).toBe('prod_test_fake');
  });

  it('persists to localStorage and resumes from it in a new store', () => {
    const first = createAppStore();
    first.dispatch(selectProduct('prod_test_fake'));
    first.dispatch(setStep(3));
    expect(window.localStorage.getItem(CHECKOUT_STORAGE_KEY)).not.toBeNull();
    const restored = restoreSnapshot(window.localStorage, Date.now());
    const second = createAppStore(restored);
    expect(second.getState().checkout.step).toBe(2);
    expect(second.getState().product.selectedProductId).toBe('prod_test_fake');
  });
});
