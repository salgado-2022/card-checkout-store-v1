/**
 * @jest-environment ./jest/jsdom-fetch-environment.ts
 */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { Provider } from 'react-redux';
import { setStep, submitSucceeded, type CheckoutStep } from '../features/checkout/checkout-slice';
import { productsLoaded, selectProduct } from '../features/product/product-slice';
import { API_BASE, CATALOG } from '../features/product/product-fixtures';
import { createAppStore, type AppStore } from './store';
import { App } from './App';

type ViteEnvGlobal = { __VITE_ENV__?: Record<string, string> };

const PRODUCTS_URL = `${API_BASE}/products`;
const server = setupServer();

beforeAll(() => {
  (globalThis as ViteEnvGlobal).__VITE_ENV__ = { VITE_API_BASE: API_BASE };
  server.listen({ onUnhandledRequest: 'error' });
});

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  server.use(http.get(PRODUCTS_URL, () => HttpResponse.json(CATALOG)));
});

afterEach(() => {
  server.resetHandlers();
});

afterAll(() => {
  server.close();
  (globalThis as ViteEnvGlobal).__VITE_ENV__ = undefined;
});

function renderApp(store: AppStore = createAppStore()): AppStore {
  render(
    <Provider store={store}>
      <App />
    </Provider>,
  );
  return store;
}

function goTo(store: AppStore, step: CheckoutStep): void {
  act(() => {
    store.dispatch(setStep(step));
  });
}

// Fills the store the way a completed card submit does, so step 3 has a product to summarise.
// submitSucceeded moves the step to 3.
function seedSummary(store: AppStore): void {
  act(() => {
    store.dispatch(productsLoaded([...CATALOG]));
    store.dispatch(selectProduct('prd-a'));
    store.dispatch(
      submitSucceeded({
        cardToken: 'tok_test_fake',
        acceptanceTokens: {
          acceptanceToken: { token: 'acc_test_fake', permalink: 'https://legal.test/terms' },
          acceptPersonalAuth: { token: 'auth_test_fake', permalink: 'https://legal.test/privacy' },
        },
        fees: { currency: 'COP', baseFeeInCents: 300000, deliveryFeeInCents: 800000 },
        customerId: 'cus_test_fake',
        cardSummary: { brand: 'VISA', lastFour: '4242' },
        installments: 1,
      }),
    );
  });
}

describe('App shell', () => {
  it('renders the product screen on step 1 with the Spanish title', async () => {
    renderApp();

    expect(screen.getByRole('heading', { level: 1, name: 'Tienda de productos' })).toBeVisible();
    await screen.findByRole('button', { name: /Producto de prueba prd-a/ });
  });

  it('keeps the product screen on step 2', async () => {
    const store = renderApp();
    await screen.findByRole('button', { name: /Producto de prueba prd-a/ });

    goTo(store, 2);

    expect(screen.getByRole('heading', { level: 1, name: 'Tienda de productos' })).toBeVisible();
  });

  it('shows the summary on step 3 without the product screen, and the status screen on step 4', async () => {
    const store = renderApp();
    await screen.findByRole('button', { name: /Producto de prueba prd-a/ });

    seedSummary(store);
    expect(screen.getByRole('heading', { level: 1, name: 'Resumen del pedido' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Tienda de productos' })).toBeNull();

    goTo(store, 4);
    expect(screen.getByRole('heading', { level: 1, name: 'No encontramos tu pago' })).toBeVisible();
    expect(screen.queryByText('Resumen del pedido')).toBeNull();
  });

  it('moves focus to the summary title when the step changes to 3', async () => {
    const store = renderApp();
    const firstCard = await screen.findByRole('button', { name: /Producto de prueba prd-a/ });
    firstCard.focus();
    expect(firstCard).toHaveFocus();

    seedSummary(store);

    expect(firstCard).not.toHaveFocus();
    expect(screen.getByRole('heading', { level: 1, name: 'Resumen del pedido' })).toHaveFocus();
  });

  it('shows the store name in the app bar above the page', async () => {
    renderApp();
    const banner = screen.getByRole('banner');
    expect(banner).toHaveTextContent('Tienda');
    expect(banner.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByRole('main')).not.toContainElement(banner);
    await screen.findByRole('button', { name: /Producto de prueba prd-a/ });
  });
  it('does not move focus on the first render', () => {
    renderApp();

    expect(document.body).toHaveFocus();
  });

  it('keeps the URL at / on every step', async () => {
    const store = renderApp();
    await screen.findByRole('button', { name: /Producto de prueba prd-a/ });

    for (const step of [2, 3, 4, 1] as const) {
      goTo(store, step);
      expect(window.location.pathname).toBe('/');
    }
  });

  it('requests GET /products again when the product screen is shown after a later step', async () => {
    let requests = 0;
    server.use(
      http.get(PRODUCTS_URL, () => {
        requests += 1;
        return HttpResponse.json(CATALOG);
      }),
    );
    const store = renderApp();
    await screen.findByRole('button', { name: /Producto de prueba prd-a/ });
    expect(requests).toBe(1);

    goTo(store, 4);
    goTo(store, 1);

    await screen.findByRole('button', { name: /Producto de prueba prd-a/ });
    expect(requests).toBe(2);
  });

  it('shows the card modal on step 2 and keeps focus in its first field', async () => {
    const store = renderApp();
    await screen.findByRole('button', { name: /Producto de prueba prd-a/ });
    goTo(store, 2);
    expect(screen.getByRole('dialog', { name: 'Datos de pago y entrega' })).toBeVisible();
    expect(screen.getByLabelText('Número de tarjeta')).toHaveFocus();
  });

  it('removes the card modal when the shopper returns to step 1', async () => {
    const store = renderApp();
    await screen.findByRole('button', { name: /Producto de prueba prd-a/ });
    goTo(store, 2);
    goTo(store, 1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('lets the shopper select a product with the keyboard', async () => {
    const store = renderApp();
    const firstCard = await screen.findByRole('button', { name: /Producto de prueba prd-a/ });

    firstCard.focus();
    await userEvent.keyboard('{Enter}');

    expect(store.getState().product.selectedProductId).toBe('prd-a');
  });
});
