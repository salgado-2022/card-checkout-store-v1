/**
 * @jest-environment ./jest/jsdom-fetch-environment.ts
 */
import { StrictMode } from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { Provider } from 'react-redux';
import { App } from '../../../app/App';
import { buildSnapshot } from '../../../app/persistence/snapshot-fixtures';
import { restoreSnapshot } from '../../../app/persistence/restore-snapshot';
import { CHECKOUT_STORAGE_KEY } from '../../../app/persistence/storage-schema';
import { payStuck, paySucceeded } from '../../../app/session-actions';
import { createAppStore, type AppStore } from '../../../app/store';
import type {
  CreateTransactionBody,
  TransactionDetailResponse,
  TransactionResponse,
  TransactionStatus,
} from '../../../shared/api/types';
import { submitSucceeded } from '../../checkout/checkout-slice';
import { updateCustomerField, updateDeliveryField } from '../../checkout/checkout-slice';
import { API_BASE, CATALOG } from '../../product/product-fixtures';
import { productsLoaded, selectProduct, setQuantity } from '../../product/product-slice';
import { attemptStarted } from '../transaction-slice';
import { MAX_POLLS, POLL_INTERVAL_MS } from '../transaction-thunks';
import { StatusScreen } from './StatusScreen';

type ViteEnvGlobal = { __VITE_ENV__?: Record<string, string> };
type Step = () => Response | Promise<Response>;

const TRANSACTION_ID = 'txn-test-1';
const GET_URL = `${API_BASE}/transactions/:id`;
const CREATE_URL = `${API_BASE}/transactions`;
const PRODUCTS_URL = `${API_BASE}/products`;
const AMOUNTS = {
  currency: 'COP',
  subtotalInCents: 24_000_000,
  baseFeeInCents: 300_000,
  deliveryFeeInCents: 800_000,
  totalInCents: 25_100_000,
};
const XSS_REASON = '<img src=x onerror=alert(1)>';

function created(status: TransactionStatus = 'PENDING'): TransactionResponse {
  return {
    id: TRANSACTION_ID,
    reference: 'ORD-TEST-1',
    status,
    amounts: AMOUNTS,
    deliveryId: 'dlv-test-1',
    card: { brand: 'VISA', lastFour: '4242' },
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

function detail(
  status: TransactionStatus,
  statusReason?: string,
  reference = 'ORD-TEST-1',
): TransactionDetailResponse {
  return {
    ...created(status),
    reference,
    ...(statusReason === undefined ? {} : { statusReason }),
    productId: 'prd-a',
    quantity: 2,
    installments: 1,
    updatedAt: '2026-01-01T00:00:10.000Z',
  };
}

const pending: Step = () => HttpResponse.json(detail('PENDING'));
const withStatus =
  (status: TransactionStatus, statusReason?: string): Step =>
  () =>
    HttpResponse.json(detail(status, statusReason));
const notFound: Step = () =>
  HttpResponse.json(
    { statusCode: 404, code: 'TRANSACTION_NOT_FOUND', message: 'x', details: [] },
    { status: 404 },
  );

const server = setupServer();
let getCalls: number;
let createKeys: (string | null)[];
let respondCreate: Step;

// Serves the steps in order; the last one repeats.
function respondWith(...steps: Step[]): void {
  let index = 0;
  server.use(
    http.get(GET_URL, () => {
      getCalls += 1;
      const step = steps[Math.min(index, steps.length - 1)];
      index += 1;
      return step();
    }),
  );
}

// Lets pending requests and timers run for `ms` of fake time.
async function elapse(ms: number): Promise<void> {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

// The countdown schedules its next tick after each render, so it advances one second per act.
async function tickSeconds(seconds: number): Promise<void> {
  for (let second = 0; second < seconds; second += 1) {
    await elapse(1000);
  }
}

function seedOrder(store: AppStore): void {
  act(() => {
    store.dispatch(productsLoaded([...CATALOG]));
    store.dispatch(selectProduct('prd-a'));
    store.dispatch(setQuantity(2));
    store.dispatch(updateCustomerField({ field: 'fullName', value: 'Ana Pérez' }));
    store.dispatch(updateDeliveryField({ field: 'addressLine1', value: 'Calle 1 # 2-3' }));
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

function startOrder(status: TransactionStatus = 'PENDING'): AppStore {
  const store = createAppStore();
  seedOrder(store);
  act(() => {
    store.dispatch(paySucceeded(created(status)));
  });
  return store;
}

function renderScreen(store: AppStore): ReturnType<typeof render> {
  return render(
    <Provider store={store}>
      <StatusScreen />
    </Provider>,
  );
}

const ATTEMPT_BODY: CreateTransactionBody = {
  productId: 'prd-a',
  quantity: 2,
  customerId: 'cus_test_fake',
  delivery: {
    recipientName: 'Ana Pérez',
    phone: '3001234567',
    addressLine1: 'Calle 1 # 2-3',
    city: 'Bogotá',
    department: 'Bogotá D.C.',
  },
  payment: { cardToken: 'tok_test_fake', installments: 1, brand: 'VISA', lastFour: '4242' },
  acceptanceToken: 'acc_test_fake',
  acceptPersonalAuth: 'auth_test_fake',
};

// A create that never answered: step 4 with no transaction id and the stored attempt.
function startStuckWithoutId(): AppStore {
  const store = createAppStore();
  seedOrder(store);
  act(() => {
    store.dispatch(attemptStarted({ key: 'idem-test-1', body: ATTEMPT_BODY }));
    store.dispatch(payStuck());
  });
  return store;
}

beforeAll(() => {
  (globalThis as ViteEnvGlobal).__VITE_ENV__ = { VITE_API_BASE: API_BASE };
  server.listen({ onUnhandledRequest: 'error' });
});
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] });
  window.localStorage.clear();
  getCalls = 0;
  createKeys = [];
  respondCreate = () => HttpResponse.json(created(), { status: 201 });
  server.use(
    http.post(CREATE_URL, ({ request }) => {
      createKeys.push(request.headers.get('Idempotency-Key'));
      return respondCreate();
    }),
    http.get(PRODUCTS_URL, () => HttpResponse.json(CATALOG)),
  );
});
afterEach(() => {
  jest.useRealTimers();
  server.resetHandlers();
});
afterAll(() => {
  server.close();
  (globalThis as ViteEnvGlobal).__VITE_ENV__ = undefined;
});

describe('StatusScreen: polling to a final status', () => {
  it('shows "Procesando tu pago" while the transaction is PENDING', async () => {
    respondWith(pending);
    renderScreen(startOrder());
    await elapse(0);
    expect(screen.getByRole('heading', { level: 1, name: 'Procesando tu pago' })).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each([
    ['APPROVED', 'Pago aprobado'],
    ['DECLINED', 'Pago rechazado'],
    ['VOIDED', 'Pago anulado'],
    ['ERROR', 'No pudimos procesar tu pago'],
  ] as const)(
    'shows the %s variant with reference, total and masked card',
    async (status, title) => {
      respondWith(pending, withStatus(status));
      renderScreen(startOrder());
      await elapse(0);
      expect(screen.getByRole('heading', { level: 1, name: 'Procesando tu pago' })).toBeVisible();
      await elapse(POLL_INTERVAL_MS);
      expect(screen.getByRole('heading', { level: 1, name: title })).toBeVisible();
      expect(screen.getByText('ORD-TEST-1')).toBeVisible();
      expect(screen.getByText('$ 251.000')).toBeVisible();
      expect(screen.getByText('VISA •••• 4242')).toBeVisible();
      expect(screen.getByRole('status')).toBeVisible();
      expect(getCalls).toBe(2);
    },
  );

  it('does not poll when the create response already carried a final status', async () => {
    respondWith(pending);
    renderScreen(startOrder('DECLINED'));
    await elapse(POLL_INTERVAL_MS * 3);
    expect(getCalls).toBe(0);
    expect(screen.getByRole('heading', { level: 1, name: 'Pago rechazado' })).toBeVisible();
  });

  it('shows the error variant when the transaction is not found, even though the status is PENDING', async () => {
    respondWith(notFound);
    const store = startOrder();
    renderScreen(store);
    await elapse(0);
    expect(screen.getByRole('heading', { level: 1, name: 'No encontramos tu pago' })).toBeVisible();
    expect(store.getState().transaction.status).toBe('PENDING');
    expect(screen.getByRole('button', { name: 'Volver a la tienda' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Intentar de nuevo' })).toBeNull();
    await elapse(POLL_INTERVAL_MS * 3);
    expect(getCalls).toBe(1);
  });

  it('shows the error variant with only "Volver a la tienda" when there is no transaction and no attempt', () => {
    const store = createAppStore();
    renderScreen(store);
    expect(screen.getByRole('heading', { level: 1, name: 'No encontramos tu pago' })).toBeVisible();
    expect(screen.queryByText('Procesando tu pago')).toBeNull();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(getCalls).toBe(0);
  });
});

describe('StatusScreen: leaving the screen', () => {
  it('counts down from 10 s on APPROVED, then clears the checkout and its storage entry', async () => {
    const store = startOrder('APPROVED');
    renderScreen(store);
    expect(window.localStorage.getItem(CHECKOUT_STORAGE_KEY)).not.toBeNull();
    expect(screen.getByText('Volverás a la tienda en 10 segundos')).toBeVisible();
    await tickSeconds(3);
    expect(screen.getByText('Volverás a la tienda en 7 segundos')).toBeVisible();
    await tickSeconds(6);
    expect(screen.getByText('Volverás a la tienda en 1 segundo')).toBeVisible();
    expect(store.getState().checkout.step).toBe(4);
    await tickSeconds(1);
    expect(store.getState().checkout.step).toBe(1);
    expect(store.getState().transaction.id).toBeNull();
    expect(store.getState().product.selectedProductId).toBeNull();
    expect(window.localStorage.getItem(CHECKOUT_STORAGE_KEY)).toBeNull();
  });

  it('"Volver a la tienda" on APPROVED leaves at once', async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const store = startOrder('APPROVED');
    renderScreen(store);
    await user.click(screen.getByRole('button', { name: 'Volver a la tienda' }));
    expect(store.getState().checkout.step).toBe(1);
    expect(window.localStorage.getItem(CHECKOUT_STORAGE_KEY)).toBeNull();
  });

  it.each(['DECLINED', 'VOIDED', 'ERROR'] as const)(
    '%s never redirects on its own and offers both buttons',
    async (status) => {
      const store = startOrder(status);
      renderScreen(store);
      await elapse(60_000);
      expect(store.getState().checkout.step).toBe(4);
      expect(screen.queryByText(/Volverás a la tienda/)).toBeNull();
      expect(screen.getByRole('button', { name: 'Intentar de nuevo' })).toBeVisible();
      expect(screen.getByRole('button', { name: 'Volver a la tienda' })).toBeVisible();
    },
  );

  it('"Intentar de nuevo" goes to step 2 keeping product, customer and delivery, and drops the id and token', async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const store = startOrder('DECLINED');
    renderScreen(store);
    await user.click(screen.getByRole('button', { name: 'Intentar de nuevo' }));
    const state = store.getState();
    expect(state.checkout.step).toBe(2);
    expect(state.product.selectedProductId).toBe('prd-a');
    expect(state.product.quantity).toBe(2);
    expect(state.checkout.customer.fullName).toBe('Ana Pérez');
    expect(state.checkout.delivery.addressLine1).toBe('Calle 1 # 2-3');
    expect(state.transaction.id).toBeNull();
    expect(state.transaction.status).toBeNull();
    expect(state.transaction.attempt).toBeNull();
    expect(state.checkout.cardToken).toBeNull();
    expect(JSON.parse(window.localStorage.getItem(CHECKOUT_STORAGE_KEY) ?? '{}')).toMatchObject({
      step: 2,
      transactionId: null,
      productId: 'prd-a',
    });
  });
});

describe('StatusScreen: stuck polling', () => {
  it('shows "Tu pago sigue en proceso" after 30 polls and "Consultar de nuevo" starts a new cycle with the same id', async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    respondWith(pending);
    const store = startOrder();
    renderScreen(store);
    await elapse((MAX_POLLS - 1) * POLL_INTERVAL_MS);
    expect(getCalls).toBe(MAX_POLLS);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Tu pago sigue en proceso' }),
    ).toBeVisible();
    respondWith(pending, withStatus('APPROVED'));
    await user.click(screen.getByRole('button', { name: 'Consultar de nuevo' }));
    await elapse(0);
    expect(getCalls).toBe(MAX_POLLS + 1);
    expect(screen.getByRole('heading', { level: 1, name: 'Procesando tu pago' })).toBeVisible();
    await elapse(POLL_INTERVAL_MS);
    expect(screen.getByRole('heading', { level: 1, name: 'Pago aprobado' })).toBeVisible();
    expect(store.getState().transaction.id).toBe(TRANSACTION_ID);
    expect(createKeys).toEqual([]);
  });

  it('shows a notice under "Volver a la tienda" that the button describes when the payment is still in process', async () => {
    respondWith(pending);
    renderScreen(startOrder());
    await elapse((MAX_POLLS - 1) * POLL_INTERVAL_MS);
    const notice =
      'Si sales ahora, tu pago puede completarse igualmente. Revisa tu correo antes de intentar de nuevo.';
    expect(screen.getByText(notice)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Volver a la tienda' })).toHaveAccessibleDescription(
      notice,
    );
  });

  it('without a transaction id "Consultar de nuevo" resends the same key once and then polls without remounting', async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    respondWith(withStatus('APPROVED'));
    const store = startStuckWithoutId();
    renderScreen(store);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Tu pago sigue en proceso' }),
    ).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Consultar de nuevo' }));
    await elapse(0);
    expect(createKeys).toEqual(['idem-test-1']);
    expect(store.getState().transaction.id).toBe(TRANSACTION_ID);
    expect(getCalls).toBe(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Pago aprobado' })).toBeVisible();
  });

  it('without a transaction id another 409 keeps the stuck screen', async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    respondCreate = () =>
      HttpResponse.json(
        { statusCode: 409, code: 'IDEMPOTENCY_KEY_IN_PROGRESS', message: 'x', details: [] },
        { status: 409 },
      );
    const store = startStuckWithoutId();
    renderScreen(store);
    await user.click(screen.getByRole('button', { name: 'Consultar de nuevo' }));
    await elapse(0);
    expect(createKeys).toEqual(['idem-test-1']);
    expect(store.getState().transaction.id).toBeNull();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Tu pago sigue en proceso' }),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Consultar de nuevo' })).toBeEnabled();
    expect(getCalls).toBe(0);
  });
});

describe('StatusScreen: statusReason', () => {
  it.each([
    ['PROVIDER_UNREACHABLE', 'No pudimos comunicarnos con el procesador de pagos'],
    ['AMOUNT_MISMATCH', 'Detectamos una diferencia en el monto del pago'],
  ])('%s shows its fixed Spanish message', async (reason, text) => {
    respondWith(withStatus('ERROR', reason));
    renderScreen(startOrder());
    await elapse(0);
    expect(screen.getByText(new RegExp(text))).toBeVisible();
    expect(screen.queryByText(reason)).toBeNull();
  });

  it.each(['Insufficient funds', 'constructor', '__proto__', XSS_REASON])(
    'any other value (%s) shows the generic message and is never rendered',
    async (reason) => {
      respondWith(withStatus('DECLINED', reason));
      const { container } = renderScreen(startOrder());
      await elapse(0);
      expect(screen.getByText('El pago no pudo completarse. Intenta de nuevo.')).toBeVisible();
      expect(screen.queryByText(reason)).toBeNull();
      expect(container.innerHTML).not.toContain('onerror');
      expect(container.querySelector('img')).toBeNull();
      expect(screen.queryByText(/onerror/)).toBeNull();
    },
  );
});

describe('StatusScreen: lifecycle', () => {
  it('unmounting cancels polling', async () => {
    respondWith(pending);
    const { unmount } = renderScreen(startOrder());
    await elapse(POLL_INTERVAL_MS);
    expect(getCalls).toBe(2);
    unmount();
    expect(jest.getTimerCount()).toBe(0);
    await elapse(POLL_INTERVAL_MS * 10);
    expect(getCalls).toBe(2);
  });

  it('a reload at step 4 resumes polling the stored id and creates no transaction', async () => {
    window.localStorage.setItem(
      CHECKOUT_STORAGE_KEY,
      JSON.stringify(
        buildSnapshot({ step: 4, transactionId: TRANSACTION_ID, savedAt: Date.now() }),
      ),
    );
    const restored = restoreSnapshot(window.localStorage, Date.now());
    expect(restored).toBeDefined();
    respondWith(pending, withStatus('APPROVED'));
    const store = createAppStore(restored);
    render(
      <Provider store={store}>
        <App />
      </Provider>,
    );
    await elapse(0);
    expect(screen.getByRole('heading', { level: 1, name: 'Procesando tu pago' })).toBeVisible();
    await elapse(POLL_INTERVAL_MS);
    expect(screen.getByRole('heading', { level: 1, name: 'Pago aprobado' })).toBeVisible();
    expect(getCalls).toBe(2);
    expect(createKeys).toEqual([]);
    expect(store.getState().transaction.id).toBe(TRANSACTION_ID);
  });

  it('under StrictMode only the second mount writes to the store', async () => {
    let call = 0;
    server.use(
      http.get(GET_URL, () => {
        call += 1;
        return HttpResponse.json(detail('APPROVED', undefined, `ORD-CALL-${call}`));
      }),
    );
    const store = startOrder();
    render(
      <StrictMode>
        <Provider store={store}>
          <StatusScreen />
        </Provider>
      </StrictMode>,
    );
    await elapse(0);
    expect(call).toBe(2);
    expect(store.getState().transaction.reference).toBe('ORD-CALL-2');
    expect(screen.getByText('ORD-CALL-2')).toBeVisible();
    expect(createKeys).toEqual([]);
  });
});
