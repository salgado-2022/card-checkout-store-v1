/**
 * @jest-environment ./jest/jsdom-fetch-environment.ts
 */
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { Provider } from 'react-redux';
import type { AppConfig } from './config';
import {
  setStep,
  updateCustomerField,
  updateDeliveryField,
} from '../features/checkout/checkout-slice';
import type { CustomerFieldUpdate, DeliveryFieldUpdate } from '../features/checkout/checkout-slice';
import { CATALOG, API_BASE } from '../features/product/product-fixtures';
import { productsLoaded, selectProduct, setQuantity } from '../features/product/product-slice';
import type { CustomerDraft, DeliveryDraft } from '../shared/api/types';
import { createAppStore, type AppStore } from './store';
import { App } from './App';

type ViteEnvGlobal = { __VITE_ENV__?: Record<string, string> };
type Respond = (call: number) => Response;

const PAYMENT_URL = 'https://pay.test/v1';
const CONFIG: AppConfig = {
  apiBase: API_BASE,
  paymentApiUrl: PAYMENT_URL,
  paymentPublicKey: 'pub_test_fake',
};
const PRODUCTS_URL = `${API_BASE}/products`;
const TOKENIZE_URL = `${PAYMENT_URL}/tokens/cards`;
const ACCEPTANCE_URL = `${API_BASE}/acceptance-tokens`;
const FEES_URL = `${API_BASE}/fees`;
const CUSTOMERS_URL = `${API_BASE}/customers`;
const CREATE_URL = `${API_BASE}/transactions`;

const CARD_NUMBER = '4242 4242 4242 4242';
const CARD_CVC = '918';
const CARD_HOLDER = 'Carlos Quimbaya';

const CUSTOMER: CustomerDraft = {
  fullName: 'Ana Pérez',
  email: 'ana@example.com',
  phone: '3001234567',
  documentType: 'CC',
  documentNumber: '1234567890',
};
const DELIVERY: DeliveryDraft = {
  recipientName: 'Ana Pérez',
  phone: '3001234567',
  addressLine1: 'Calle 1 # 2-3',
  city: 'Bogotá',
  department: 'Bogotá D.C.',
};

const transactionResponse = {
  id: 'txn-test-1',
  reference: 'ORD-TEST-1',
  status: 'PENDING',
  amounts: {
    currency: 'COP',
    subtotalInCents: 24_000_000,
    baseFeeInCents: 300_000,
    deliveryFeeInCents: 800_000,
    totalInCents: 25_100_000,
  },
  deliveryId: 'dlv-test-1',
  card: { brand: 'VISA', lastFour: '4242' },
  createdAt: '2026-01-01T00:00:00.000Z',
};

const server = setupServer();
let calls: {
  tokenize: number;
  acceptance: number;
  fees: number;
  customers: number;
  create: number;
};
let bodies: unknown[];
let keys: (string | null)[];
let randomCalls: number;
let respondCreate: Respond;

const created: Respond = () => HttpResponse.json(transactionResponse, { status: 201 });
const providerError: Respond = () =>
  HttpResponse.json(
    { statusCode: 502, code: 'PAYMENT_PROVIDER_ERROR', message: 'x', details: [] },
    { status: 502 },
  );
const outOfStock: Respond = () =>
  HttpResponse.json(
    {
      statusCode: 409,
      code: 'INSUFFICIENT_STOCK',
      message: 'x',
      details: ['quantity: available=1'],
    },
    { status: 409 },
  );

function futureExpiry(): string {
  const year = (new Date().getFullYear() + 1) % 100;
  return `12${String(year).padStart(2, '0')}`;
}

function field(label: string): HTMLInputElement {
  return screen.getByLabelText(label) as HTMLInputElement;
}

// Renders App on step 2 with a selected product, the customer and the delivery already typed.
function renderAtModal(): AppStore {
  const store = createAppStore(undefined, CONFIG);
  act(() => {
    store.dispatch(productsLoaded([...CATALOG]));
    store.dispatch(selectProduct('prd-a'));
    store.dispatch(setQuantity(2));
    for (const [name, value] of Object.entries(CUSTOMER)) {
      store.dispatch(updateCustomerField({ field: name, value } as CustomerFieldUpdate));
    }
    for (const [name, value] of Object.entries(DELIVERY)) {
      store.dispatch(updateDeliveryField({ field: name, value } as DeliveryFieldUpdate));
    }
    store.dispatch(setStep(2));
  });
  render(
    <Provider store={store}>
      <App />
    </Provider>,
  );
  return store;
}

// Types a valid card into the modal and submits it. Ends on step 3 when the submit succeeds.
async function submitCard(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.type(field('Número de tarjeta'), CARD_NUMBER);
  await user.type(field('Nombre del titular'), CARD_HOLDER);
  await user.type(field('Vencimiento (MM/AA)'), futureExpiry());
  await user.type(field('CVC'), CARD_CVC);
  await user.click(screen.getByRole('button', { name: /Continuar|Validando tu tarjeta/ }));
  await screen.findByRole('heading', { level: 1, name: 'Resumen del pedido' });
}

async function acceptAndPay(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(screen.getByRole('checkbox', { name: /términos y condiciones/ }));
  await user.click(screen.getByRole('checkbox', { name: /datos personales/ }));
  await user.click(screen.getByRole('button', { name: /^Pagar \$ 251\.000$/ }));
}

beforeAll(() => {
  (globalThis as ViteEnvGlobal).__VITE_ENV__ = { VITE_API_BASE: API_BASE };
  server.listen({ onUnhandledRequest: 'error' });
});

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
  calls = { tokenize: 0, acceptance: 0, fees: 0, customers: 0, create: 0 };
  bodies = [];
  keys = [];
  randomCalls = 0;
  respondCreate = created;
  jest.spyOn(crypto, 'randomUUID').mockImplementation(() => {
    randomCalls += 1;
    return `idem-test-${randomCalls}` as unknown as ReturnType<typeof crypto.randomUUID>;
  });
  server.use(
    http.get(PRODUCTS_URL, () => HttpResponse.json(CATALOG)),
    http.get(`${API_BASE}/transactions/:id`, () =>
      HttpResponse.json({
        ...transactionResponse,
        productId: 'prd-a',
        quantity: 2,
        installments: 1,
      }),
    ),
    http.post(TOKENIZE_URL, () => {
      calls.tokenize += 1;
      return HttpResponse.json({ data: { id: 'tok_test_fake' } });
    }),
    http.get(ACCEPTANCE_URL, () => {
      calls.acceptance += 1;
      return HttpResponse.json({
        acceptanceToken: { token: 'acc_test_fake', permalink: 'https://legal.test/terms' },
        acceptPersonalAuth: { token: 'auth_test_fake', permalink: 'https://legal.test/privacy' },
      });
    }),
    http.get(FEES_URL, () => {
      calls.fees += 1;
      return HttpResponse.json({
        currency: 'COP',
        baseFeeInCents: 300000,
        deliveryFeeInCents: 800000,
      });
    }),
    http.post(CUSTOMERS_URL, () => {
      calls.customers += 1;
      return HttpResponse.json(
        {
          ...CUSTOMER,
          id: 'cus_test_fake',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        { status: 201 },
      );
    }),
    http.post(CREATE_URL, async ({ request }) => {
      calls.create += 1;
      bodies.push(await request.json());
      keys.push(request.headers.get('Idempotency-Key'));
      return respondCreate(calls.create);
    }),
  );
});

afterEach(() => {
  server.resetHandlers();
  jest.restoreAllMocks();
});

afterAll(() => {
  server.close();
  (globalThis as ViteEnvGlobal).__VITE_ENV__ = undefined;
});

describe('summary and payment through App with the real store', () => {
  it('pays the order, sends no amount and no card data, and shows step 4', async () => {
    const user = userEvent.setup();
    const store = renderAtModal();
    await submitCard(user);
    await acceptAndPay(user);

    await waitFor(() => expect(store.getState().checkout.step).toBe(4));
    expect(screen.getByRole('heading', { level: 1, name: 'Procesando tu pago' })).toBeVisible();
    expect(store.getState().transaction.id).toBe('txn-test-1');
    expect(calls).toEqual({ tokenize: 1, acceptance: 1, fees: 1, customers: 1, create: 1 });
    expect(keys).toEqual(['idem-test-1']);
    expect(bodies[0]).toEqual({
      productId: 'prd-a',
      quantity: 2,
      customerId: 'cus_test_fake',
      delivery: DELIVERY,
      payment: { cardToken: 'tok_test_fake', installments: 1, brand: 'VISA', lastFour: '4242' },
      acceptanceToken: 'acc_test_fake',
      acceptPersonalAuth: 'auth_test_fake',
    });
    const serialized = JSON.stringify(bodies);
    expect(serialized).not.toContain('4242424242424242');
    expect(serialized).not.toContain(CARD_CVC);
  });

  it('"Editar" returns to the card modal with customer and delivery kept and tokens discarded', async () => {
    const user = userEvent.setup();
    const store = renderAtModal();
    await submitCard(user);

    await user.click(screen.getByRole('button', { name: 'Editar' }));

    expect(screen.getByRole('dialog', { name: 'Datos de pago y entrega' })).toBeVisible();
    expect(field('Nombre completo')).toHaveValue('Ana Pérez');
    expect(field('Número de tarjeta')).toHaveValue('');
    const state = store.getState().checkout;
    expect(state.step).toBe(2);
    expect(state.cardToken).toBeNull();
    expect(state.acceptanceTokens).toBeNull();
    expect(state.fees).toBeNull();

    await submitCard(user);
    expect(calls).toEqual({ tokenize: 2, acceptance: 2, fees: 2, customers: 2, create: 0 });
  });

  it('502 then "Intentar de nuevo" keeps the order, asks the card again and uses a new key', async () => {
    const user = userEvent.setup();
    respondCreate = (call) => (call === 1 ? providerError(call) : created(call));
    const store = renderAtModal();
    await submitCard(user);
    await acceptAndPay(user);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No pudimos procesar tu pago. Intenta de nuevo.',
    );
    await user.click(screen.getByRole('button', { name: 'Intentar de nuevo' }));

    await screen.findByRole('dialog', { name: 'Datos de pago y entrega' });
    const state = store.getState();
    expect(state.checkout.step).toBe(2);
    expect(state.checkout.cardToken).toBeNull();
    expect(state.checkout.acceptanceTokens).toBeNull();
    expect(state.checkout.fees).toBeNull();
    expect(state.checkout.customerId).toBe('cus_test_fake');
    expect(state.checkout.delivery.addressLine1).toBe('Calle 1 # 2-3');
    expect(state.product.selectedProductId).toBe('prd-a');
    expect(state.product.quantity).toBe(2);
    expect(state.transaction.attempt).toBeNull();
    expect(field('Número de tarjeta')).toHaveValue('');
    expect(field('Nombre completo')).toHaveValue('Ana Pérez');

    await submitCard(user);
    expect(calls).toEqual({ tokenize: 2, acceptance: 2, fees: 2, customers: 2, create: 1 });

    await acceptAndPay(user);
    await waitFor(() => expect(store.getState().checkout.step).toBe(4));
    expect(keys).toEqual(['idem-test-1', 'idem-test-2']);
    expect(calls.create).toBe(2);
  });

  it('insufficient stock shows the available units and "Volver al catálogo" returns to step 1', async () => {
    const user = userEvent.setup();
    respondCreate = outOfStock;
    const store = renderAtModal();
    await submitCard(user);
    await acceptAndPay(user);

    expect(await screen.findByText('Unidades disponibles: 1')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Volver al catálogo' }));

    await screen.findByRole('heading', { level: 1, name: 'Tienda de productos' });
    expect(store.getState().checkout.step).toBe(1);
  });
});
