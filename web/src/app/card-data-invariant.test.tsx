/**
 * @jest-environment ./jest/jsdom-fetch-environment.ts
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { Provider } from 'react-redux';
import type { Middleware, UnknownAction } from '@reduxjs/toolkit';
import { CATALOG, API_BASE, makeProduct } from '../features/product/product-fixtures';
import type { Product } from '../shared/api/types';
import type { AppConfig } from './config';
import { createAppStore, type AppStore } from './store';
import { App } from './App';

type ViteEnvGlobal = { __VITE_ENV__?: Record<string, string> };
type User = ReturnType<typeof userEvent.setup>;
type RecordedAction = { type: unknown; payload: unknown; meta: unknown; error: unknown };

const PAYMENT_URL = 'https://pay.test/v1';
const TOKENIZE_URL = `${PAYMENT_URL}/tokens/cards`;
const CUSTOMERS_URL = `${API_BASE}/customers`;
const CONFIG: AppConfig = {
  apiBase: API_BASE,
  paymentApiUrl: PAYMENT_URL,
  paymentPublicKey: 'pub_test_fake',
};
const CARD_TOKEN = 'tok_test_fake';

// Card data under test. The holder differs from the customer name so the holder check is meaningful.
const CARD_NUMBER_SPACED = '4242 4242 4242 4242';
const CARD_NUMBER_DIGITS = '4242424242424242';
const CARD_CVC = '987';
const CARD_HOLDER = 'Lucía Montoya Vargas';
const CUSTOMER_NAME = 'Ana Pérez';

const server = setupServer();
let stockOfFirstProduct: number;
let recorded: RecordedAction[];

function catalog(): Product[] {
  return [{ ...makeProduct('prd-a', stockOfFirstProduct) }, ...CATALOG.slice(1)];
}

// Records every plain action that reaches the middleware chain, including those dispatched
// inside thunks. Thunk functions are consumed by redux-thunk before this point.
function recordingMiddleware(log: RecordedAction[]): Middleware {
  return () => (next) => (action) => {
    if (typeof action === 'object' && action !== null) {
      const plain = action as Partial<UnknownAction> & Record<string, unknown>;
      log.push({
        type: plain.type,
        payload: plain.payload,
        meta: plain.meta,
        error: plain.error,
      });
    }
    return next(action);
  };
}

// Error instances serialize to {} by default, so their message is kept explicitly.
function serialize(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item instanceof Error ? { name: item.name, message: item.message } : item,
  );
}

function futureExpiry(): { mm: string; yy: string } {
  const year = (new Date().getFullYear() + 1) % 100;
  return { mm: '12', yy: String(year).padStart(2, '0') };
}

function field(label: string): HTMLInputElement {
  return screen.getByLabelText(label) as HTMLInputElement;
}

async function fillOrderAndCard(user: User): Promise<void> {
  const { mm, yy } = futureExpiry();
  await user.type(field('Nombre completo'), CUSTOMER_NAME);
  await user.type(field('Correo electrónico'), 'ana@example.com');
  await user.type(field('Celular'), '3001234567');
  await user.type(field('Número de documento'), '1234567890');
  await user.type(field('Nombre de quien recibe'), CUSTOMER_NAME);
  await user.type(field('Celular de quien recibe'), '3001234567');
  await user.type(field('Dirección'), 'Calle 1 # 2-3');
  await user.type(field('Ciudad'), 'Bogotá');
  await user.selectOptions(field('Departamento'), 'Bogotá D.C.');
  await user.type(field('Número de tarjeta'), CARD_NUMBER_SPACED);
  await user.type(field('Nombre del titular'), CARD_HOLDER);
  await user.type(field('Vencimiento (MM/AA)'), `${mm}${yy}`);
  await user.type(field('CVC'), CARD_CVC);
}

// Renders the app with a real store, goes from the catalog to the modal and fills it in.
async function openFilledModal(user: User): Promise<AppStore> {
  const store = createAppStore(undefined, CONFIG, [recordingMiddleware(recorded)]);
  render(
    <Provider store={store}>
      <App />
    </Provider>,
  );
  await user.click(await screen.findByRole('button', { name: /Producto de prueba prd-a/ }));
  await user.click(screen.getByRole('button', { name: 'Comprar' }));
  await screen.findByRole('dialog', { name: 'Datos de pago y entrega' });
  await fillOrderAndCard(user);
  return store;
}

function submitModal(user: User): Promise<void> {
  return user.click(screen.getByRole('button', { name: /Continuar|Validando tu tarjeta/ }));
}

// Asserts that no serialized state or action contains card data. The fixed values cover the
// number with and without spaces, the CVC, the expiry in both forms and the holder name.
function expectNoCardData(store: AppStore): void {
  const { mm, yy } = futureExpiry();
  const forbidden = [
    CARD_NUMBER_DIGITS,
    CARD_NUMBER_SPACED,
    CARD_CVC,
    `${mm}/${yy}`,
    `${mm}${yy}`,
    CARD_HOLDER,
  ];
  const haystacks = [
    JSON.stringify(store.getState()),
    ...recorded.map((action) => serialize(action)),
  ];
  for (const haystack of haystacks) {
    for (const value of forbidden) {
      expect(haystack).not.toContain(value);
    }
  }
}

beforeAll(() => {
  (globalThis as ViteEnvGlobal).__VITE_ENV__ = { VITE_API_BASE: API_BASE };
  server.listen({ onUnhandledRequest: 'error' });
});

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
  stockOfFirstProduct = 9;
  recorded = [];
  server.use(
    http.get(`${API_BASE}/products`, () => HttpResponse.json(catalog())),
    http.post(TOKENIZE_URL, () => HttpResponse.json({ data: { id: CARD_TOKEN } })),
    http.get(`${API_BASE}/acceptance-tokens`, () =>
      HttpResponse.json({
        acceptanceToken: { token: 'acc_test_fake', permalink: 'https://legal.test/terms' },
        acceptPersonalAuth: { token: 'auth_test_fake', permalink: 'https://legal.test/privacy' },
      }),
    ),
    http.get(`${API_BASE}/fees`, () =>
      HttpResponse.json({ currency: 'COP', baseFeeInCents: 300000, deliveryFeeInCents: 800000 }),
    ),
    http.post(CUSTOMERS_URL, async ({ request }) =>
      HttpResponse.json(
        {
          ...((await request.json()) as object),
          id: 'cus_test_fake',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        { status: 201 },
      ),
    ),
  );
});

afterEach(() => {
  server.resetHandlers();
});

afterAll(() => {
  server.close();
  (globalThis as ViteEnvGlobal).__VITE_ENV__ = undefined;
});

describe('card data never enters Redux', () => {
  it('keeps card number, CVC, expiry and holder out of state and actions after a successful submit', async () => {
    const user = userEvent.setup();
    const store = await openFilledModal(user);

    await submitModal(user);
    await waitFor(() => expect(store.getState().checkout.step).toBe(3));

    expect(recorded.map((action) => action.type)).toContain('checkout/submitSucceeded');
    expectNoCardData(store);
    expect(JSON.stringify(store.getState())).toContain('4242');
  });

  it('keeps card data out of state and actions after a tokenization 422', async () => {
    server.use(
      http.post(TOKENIZE_URL, () => HttpResponse.json({ error: 'rejected' }, { status: 422 })),
    );
    const user = userEvent.setup();
    const store = await openFilledModal(user);

    await submitModal(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('Revisa los datos de tu tarjeta.');

    expect(store.getState().checkout.step).toBe(2);
    expect(recorded.map((action) => action.type)).toContain('checkout/submitFailed');
    expectNoCardData(store);
  });

  it('keeps card data out of state and actions after a failed customer call', async () => {
    server.use(http.post(CUSTOMERS_URL, () => HttpResponse.json({}, { status: 500 })));
    const user = userEvent.setup();
    const store = await openFilledModal(user);

    await submitModal(user);
    expect(await screen.findByRole('alert')).toBeVisible();

    expect(store.getState().checkout.step).toBe(2);
    expect(recorded.map((action) => action.type)).toContain('checkout/submitFailed');
    expectNoCardData(store);
  });
});
