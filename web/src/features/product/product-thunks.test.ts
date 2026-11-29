/**
 * @jest-environment ./jest/jsdom-fetch-environment.ts
 */
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { createAppStore } from '../../app/store';
import { initialCheckoutState, type CheckoutStep } from '../checkout/checkout-slice';
import { initialProductState } from './product-slice';
import { initialTransactionState } from '../transaction/transaction-slice';
import { API_BASE, CATALOG, makeProduct } from './product-fixtures';
import { fetchProducts } from './product-thunks';

type ViteEnvGlobal = { __VITE_ENV__?: Record<string, string> };

const server = setupServer();

beforeAll(() => {
  (globalThis as ViteEnvGlobal).__VITE_ENV__ = { VITE_API_BASE: API_BASE };
  server.listen({ onUnhandledRequest: 'error' });
});

afterEach(() => {
  server.resetHandlers();
});

afterAll(() => {
  server.close();
  (globalThis as ViteEnvGlobal).__VITE_ENV__ = undefined;
});

// A store restored from a snapshot: the given step and selected product.
function storeAt(step: CheckoutStep, selectedProductId: string | null) {
  return createAppStore({
    product: { ...initialProductState, selectedProductId, quantity: 2 },
    checkout: { ...initialCheckoutState, step },
    transaction: initialTransactionState,
  });
}

describe('fetchProducts', () => {
  it('loads the catalog and marks the list ready', async () => {
    server.use(http.get(`${API_BASE}/products`, () => HttpResponse.json(CATALOG)));
    const store = createAppStore();

    await store.dispatch(fetchProducts());

    expect(store.getState().product.status).toBe('ready');
    expect(store.getState().product.items).toEqual(CATALOG);
  });

  it('marks the list as loading while the request is pending', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get(`${API_BASE}/products`, async () => {
        await gate;
        return HttpResponse.json(CATALOG);
      }),
    );
    const store = createAppStore();

    const pending = store.dispatch(fetchProducts());
    expect(store.getState().product.status).toBe('loading');

    release();
    await pending;
    expect(store.getState().product.status).toBe('ready');
  });

  it('stores a network failure without throwing', async () => {
    server.use(http.get(`${API_BASE}/products`, () => HttpResponse.error()));
    const store = createAppStore();

    await expect(store.dispatch(fetchProducts())).resolves.toBeUndefined();

    expect(store.getState().product.status).toBe('error');
    expect(store.getState().product.error).toEqual({ kind: 'network' });
  });

  it('stores an HTTP failure with its API error body', async () => {
    const body = { statusCode: 500, code: 'INTERNAL_ERROR', message: 'Internal error' };
    server.use(http.get(`${API_BASE}/products`, () => HttpResponse.json(body, { status: 500 })));
    const store = createAppStore();

    await store.dispatch(fetchProducts());

    expect(store.getState().product.error).toEqual({ kind: 'http', status: 500, body });
  });

  it('clears a restored step 2 checkout when its product is no longer listed', async () => {
    server.use(http.get(`${API_BASE}/products`, () => HttpResponse.json(CATALOG)));
    const store = storeAt(2, 'prd-gone');

    await store.dispatch(fetchProducts());

    expect(store.getState().checkout.step).toBe(1);
    expect(store.getState().product.selectedProductId).toBeNull();
    expect(store.getState().product.quantity).toBe(1);
  });

  it('keeps a step 2 checkout when its product is still listed', async () => {
    server.use(http.get(`${API_BASE}/products`, () => HttpResponse.json(CATALOG)));
    const store = storeAt(2, 'prd-b');

    await store.dispatch(fetchProducts());

    expect(store.getState().checkout.step).toBe(2);
    expect(store.getState().product.selectedProductId).toBe('prd-b');
  });

  it('keeps a step 4 checkout even when its product is no longer listed', async () => {
    server.use(http.get(`${API_BASE}/products`, () => HttpResponse.json(CATALOG)));
    const store = storeAt(4, 'prd-gone');

    await store.dispatch(fetchProducts());

    expect(store.getState().checkout.step).toBe(4);
    expect(store.getState().product.selectedProductId).toBe('prd-gone');
  });

  it('does not clear the checkout when the request fails', async () => {
    server.use(http.get(`${API_BASE}/products`, () => HttpResponse.error()));
    const store = storeAt(2, 'prd-gone');

    await store.dispatch(fetchProducts());

    expect(store.getState().checkout.step).toBe(2);
  });

  it('clamps a selected quantity to the new stock', async () => {
    server.use(
      http.get(`${API_BASE}/products`, () => HttpResponse.json([makeProduct('prd-gone', 1)])),
    );
    const store = createAppStore({
      product: { ...initialProductState, selectedProductId: 'prd-gone', quantity: 4 },
      checkout: { ...initialCheckoutState, step: 1 },
      transaction: initialTransactionState,
    });

    await store.dispatch(fetchProducts());

    expect(store.getState().product.quantity).toBe(1);
  });
});
