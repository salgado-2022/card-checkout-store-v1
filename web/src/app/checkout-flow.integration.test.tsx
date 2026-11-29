/**
 * @jest-environment ./jest/jsdom-fetch-environment.ts
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { Provider } from 'react-redux';
import { CATALOG, API_BASE, makeProduct } from '../features/product/product-fixtures';
import { CHECKOUT_STORAGE_KEY } from './persistence/storage-schema';
import type { Product, TransactionStatus } from '../shared/api/types';
import type { AppConfig } from './config';
import { createAppStore, type AppStore } from './store';
import { App } from './App';

type ViteEnvGlobal = { __VITE_ENV__?: Record<string, string> };
type User = ReturnType<typeof userEvent.setup>;

const PAYMENT_URL = 'https://pay.test/v1';
const CONFIG: AppConfig = {
  apiBase: API_BASE,
  paymentApiUrl: PAYMENT_URL,
  paymentPublicKey: 'pub_test_fake',
};
const CARD_NUMBER = '4242 4242 4242 4242';
const CARD_CVC = '918';
const AMOUNTS = {
  currency: 'COP',
  subtotalInCents: 24_000_000,
  baseFeeInCents: 300_000,
  deliveryFeeInCents: 800_000,
  totalInCents: 25_100_000,
};
const SOLD_STOCK = 7;

const server = setupServer();
let stockOfFirstProduct: number;
let finalStatus: TransactionStatus;
let createCalls: number;
let getCalls: number;

function catalog(): Product[] {
  return [{ ...makeProduct('prd-a', stockOfFirstProduct) }, ...CATALOG.slice(1)];
}

function transaction(status: TransactionStatus) {
  return {
    id: 'txn-test-1',
    reference: 'ORD-TEST-1',
    status,
    amounts: AMOUNTS,
    deliveryId: 'dlv-test-1',
    card: { brand: 'VISA', lastFour: '4242' },
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function futureExpiry(): string {
  const year = (new Date().getFullYear() + 1) % 100;
  return `12${String(year).padStart(2, '0')}`;
}

function field(label: string): HTMLInputElement {
  return screen.getByLabelText(label) as HTMLInputElement;
}

async function fillOrder(user: User): Promise<void> {
  await user.type(field('Nombre completo'), 'Ana Pérez');
  await user.type(field('Correo electrónico'), 'ana@example.com');
  await user.type(field('Celular'), '3001234567');
  await user.type(field('Número de documento'), '1234567890');
  await user.type(field('Nombre de quien recibe'), 'Ana Pérez');
  await user.type(field('Celular de quien recibe'), '3001234567');
  await user.type(field('Dirección'), 'Calle 1 # 2-3');
  await user.type(field('Ciudad'), 'Bogotá');
  await user.selectOptions(field('Departamento'), 'Bogotá D.C.');
  await user.type(field('Número de tarjeta'), CARD_NUMBER);
  await user.type(field('Nombre del titular'), 'Carlos Quimbaya');
  await user.type(field('Vencimiento (MM/AA)'), futureExpiry());
  await user.type(field('CVC'), CARD_CVC);
}

// Catalog, detail, modal, summary and pay. Ends on the status screen.
async function checkoutFromCatalog(user: User): Promise<AppStore> {
  const store = createAppStore(undefined, CONFIG);
  render(
    <Provider store={store}>
      <App />
    </Provider>,
  );
  await user.click(await screen.findByRole('button', { name: /Producto de prueba prd-a/ }));
  await user.click(screen.getByRole('button', { name: 'Aumentar cantidad' }));
  await user.click(screen.getByRole('button', { name: 'Comprar' }));
  await screen.findByRole('dialog', { name: 'Datos de pago y entrega' });
  await fillOrder(user);
  await user.click(screen.getByRole('button', { name: /Continuar|Validando tu tarjeta/ }));
  await screen.findByRole('heading', { level: 1, name: 'Resumen del pedido' });
  expect(screen.getByText('VISA •••• 4242')).toBeVisible();
  await user.click(screen.getByRole('checkbox', { name: /términos y condiciones/ }));
  await user.click(screen.getByRole('checkbox', { name: /datos personales/ }));
  await user.click(screen.getByRole('button', { name: 'Pagar $ 251.000' }));
  return store;
}

beforeAll(() => {
  (globalThis as ViteEnvGlobal).__VITE_ENV__ = { VITE_API_BASE: API_BASE };
  server.listen({ onUnhandledRequest: 'error' });
});
beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
  stockOfFirstProduct = 9;
  finalStatus = 'APPROVED';
  createCalls = 0;
  getCalls = 0;
  server.use(
    http.get(`${API_BASE}/products`, () => HttpResponse.json(catalog())),
    http.post(`${PAYMENT_URL}/tokens/cards`, () =>
      HttpResponse.json({ data: { id: 'tok_test_fake' } }),
    ),
    http.get(`${API_BASE}/acceptance-tokens`, () =>
      HttpResponse.json({
        acceptanceToken: { token: 'acc_test_fake', permalink: 'https://legal.test/terms' },
        acceptPersonalAuth: { token: 'auth_test_fake', permalink: 'https://legal.test/privacy' },
      }),
    ),
    http.get(`${API_BASE}/fees`, () =>
      HttpResponse.json({ currency: 'COP', baseFeeInCents: 300000, deliveryFeeInCents: 800000 }),
    ),
    http.post(`${API_BASE}/customers`, async ({ request }) =>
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
    http.post(`${API_BASE}/transactions`, () => {
      createCalls += 1;
      return HttpResponse.json(transaction('PENDING'), { status: 201 });
    }),
    http.get(`${API_BASE}/transactions/:id`, () => {
      getCalls += 1;
      if (finalStatus === 'APPROVED') {
        stockOfFirstProduct = SOLD_STOCK;
      }
      return HttpResponse.json({
        ...transaction(finalStatus),
        productId: 'prd-a',
        quantity: 2,
        installments: 1,
        updatedAt: '2026-01-01T00:00:10.000Z',
      });
    }),
  );
});
afterEach(() => {
  server.resetHandlers();
});
afterAll(() => {
  server.close();
  (globalThis as ViteEnvGlobal).__VITE_ENV__ = undefined;
});

describe('full checkout flow against msw', () => {
  it('catalog, modal, summary, APPROVED and back to the catalog with refreshed stock', async () => {
    const user = userEvent.setup();
    const store = await checkoutFromCatalog(user);
    expect(await screen.findByRole('heading', { level: 1, name: 'Pago aprobado' })).toBeVisible();
    expect(screen.getByText('ORD-TEST-1')).toBeVisible();
    expect(screen.getByText('$ 251.000')).toBeVisible();
    expect(screen.getByText('VISA •••• 4242')).toBeVisible();
    expect(screen.getByText(/Volverás a la tienda en \d+ segundos?/)).toBeVisible();
    expect(window.localStorage.getItem(CHECKOUT_STORAGE_KEY)).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'Volver a la tienda' }));
    const card = await screen.findByRole('button', { name: /Producto de prueba prd-a/ });
    expect(within(card).getByText(`Disponibles: ${SOLD_STOCK}`)).toBeVisible();
    expect(store.getState().checkout.step).toBe(1);
    expect(store.getState().transaction.id).toBeNull();
    expect(window.localStorage.getItem(CHECKOUT_STORAGE_KEY)).toBeNull();
    expect(createCalls).toBe(1);
    expect(getCalls).toBe(1);
  });

  it('the same path ending DECLINED keeps the stock and offers "Intentar de nuevo"', async () => {
    finalStatus = 'DECLINED';
    const user = userEvent.setup();
    const store = await checkoutFromCatalog(user);
    expect(await screen.findByRole('heading', { level: 1, name: 'Pago rechazado' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Intentar de nuevo' })).toBeVisible();
    expect(screen.queryByText(/Volverás a la tienda/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Volver a la tienda' }));
    const card = await screen.findByRole('button', { name: /Producto de prueba prd-a/ });
    expect(within(card).getByText('Disponibles: 9')).toBeVisible();
    expect(store.getState().checkout.step).toBe(1);
    expect(window.localStorage.getItem(CHECKOUT_STORAGE_KEY)).toBeNull();
  });

  it('"Intentar de nuevo" after DECLINED reopens the modal with the order data kept and the card empty', async () => {
    finalStatus = 'DECLINED';
    const user = userEvent.setup();
    await checkoutFromCatalog(user);
    await user.click(await screen.findByRole('button', { name: 'Intentar de nuevo' }));
    await screen.findByRole('dialog', { name: 'Datos de pago y entrega' });
    expect(field('Nombre completo')).toHaveValue('Ana Pérez');
    expect(field('Dirección')).toHaveValue('Calle 1 # 2-3');
    expect(field('Número de tarjeta')).toHaveValue('');
    expect(field('CVC')).toHaveValue('');
  });
});
