/**
 * @jest-environment node
 */
// msw v2 needs the Fetch API globals, which the node test environment provides.
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import type { AppConfig } from '../../app/config';
import { clearCheckout, restartAfterProviderError } from '../../app/session-actions';
import { createAppStore } from '../../app/store';
import type { ApiError } from '../../shared/api/client';
import type { CreateTransactionBody, TransactionResponse } from '../../shared/api/types';
import { setStep, submitSucceeded, updateDeliveryField } from '../checkout/checkout-slice';
import { makeProduct } from '../product/product-fixtures';
import { productsLoaded, selectProduct, setQuantity } from '../product/product-slice';
import { attemptReset, payStarted } from './transaction-slice';
import {
  attemptCreate,
  buildCreateTransactionBody,
  isUnknownOutcome,
  MAX_RETRIES,
  payTransaction,
  retryPendingCreate,
  RETRY_DELAY_MS,
  type Wait,
} from './transaction-thunks';

type ViteEnvGlobal = { __VITE_ENV__?: Record<string, string> };
type Handler = ReturnType<typeof http.post>;
type Step = () => Response | Promise<Response>;

const API_BASE = 'https://api.test/api/v1';
const CONFIG: AppConfig = {
  apiBase: API_BASE,
  paymentApiUrl: 'https://pay.test/v1',
  paymentPublicKey: 'pub_test_fake',
};
const FIRST_ATTEMPT_ID = 'idem-test-1';
const SECOND_ATTEMPT_ID = 'idem-test-2';
const CARD_TOKEN = 'tok_test_fake';
const CREATE_URL = `${API_BASE}/transactions`;
const AMOUNT_WORDS = /amount|total|fee|price|subtotal|cents/i;

const transactionResponse: TransactionResponse = {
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
let bodies: unknown[];
let idempotencyHeaders: (string | null)[];
let randomCalls: number;

const created: Step = () => HttpResponse.json(transactionResponse, { status: 201 });
const replayed: Step = () => HttpResponse.json(transactionResponse, { status: 200 });
const networkError: Step = () => HttpResponse.error();
const invalidJson: Step = () => new HttpResponse('<html>', { status: 201 });
const serverErrorNoEnvelope: Step = () => new HttpResponse('Bad gateway', { status: 503 });
const envelope =
  (status: number, code: string, details: string[] = []): Step =>
  () =>
    HttpResponse.json({ statusCode: status, code, message: 'x', details }, { status });
const inProgress = envelope(409, 'IDEMPOTENCY_KEY_IN_PROGRESS');

// Serves the steps in order; the last one repeats. Records every body and Idempotency-Key header.
function respondWith(...steps: Step[]): Handler {
  let index = 0;
  return http.post(CREATE_URL, async ({ request }) => {
    bodies.push(await request.json());
    idempotencyHeaders.push(request.headers.get('Idempotency-Key'));
    const step = steps[Math.min(index, steps.length - 1)];
    index += 1;
    return step();
  });
}

function deferred(): { promise: Promise<void>; release: () => void } {
  let release: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

function newWait() {
  return jest.fn<Promise<void>, [number]>(async () => undefined);
}

// A store on step 3 with everything a payment needs.
function readyStore(delivery: { addressLine2?: string; postalCode?: string } = {}) {
  const store = createAppStore(undefined, CONFIG);
  store.dispatch(productsLoaded([makeProduct('prd-a', 9)]));
  store.dispatch(selectProduct('prd-a'));
  store.dispatch(setQuantity(2));
  const fields = {
    recipientName: 'Ana Pérez',
    phone: '3001234567',
    addressLine1: 'Calle 1 # 2-3',
    city: 'Bogotá',
    department: 'Bogotá D.C.',
    ...delivery,
  };
  for (const [field, value] of Object.entries(fields)) {
    store.dispatch(
      updateDeliveryField({ field: field as keyof typeof fields, value } as Parameters<
        typeof updateDeliveryField
      >[0]),
    );
  }
  seedCheckout(store);
  return store;
}

function seedCheckout(store: ReturnType<typeof createAppStore>): void {
  store.dispatch(
    submitSucceeded({
      cardToken: CARD_TOKEN,
      acceptanceTokens: {
        acceptanceToken: { token: 'acc_test_fake', permalink: 'https://legal.test/terms' },
        acceptPersonalAuth: { token: 'auth_test_fake', permalink: 'https://legal.test/privacy' },
      },
      fees: { currency: 'COP', baseFeeInCents: 300000, deliveryFeeInCents: 800000 },
      customerId: 'cus_test_fake',
      cardSummary: { brand: 'VISA', lastFour: '4242' },
      installments: 3,
    }),
  );
}

type TestStore = ReturnType<typeof readyStore>;

const pay = (store: TestStore, wait: Wait) => store.dispatch(payTransaction({ wait }));

// Drives the store into the stuck state (409 on the 4 sends) with the transaction id still null.
async function stuckStore(): Promise<TestStore> {
  server.use(respondWith(inProgress));
  const store = readyStore();
  await pay(store, newWait());
  bodies = [];
  idempotencyHeaders = [];
  server.resetHandlers();
  return store;
}

function readyBody(store: TestStore): CreateTransactionBody {
  const body = buildCreateTransactionBody(store.getState());
  expect(body).not.toBeNull();
  return body as CreateTransactionBody;
}

function collectKeys(value: unknown, found: string[] = []): string[] {
  if (value !== null && typeof value === 'object') {
    for (const [name, inner] of Object.entries(value)) {
      found.push(name);
      collectKeys(inner, found);
    }
  }
  return found;
}

beforeAll(() => {
  (globalThis as ViteEnvGlobal).__VITE_ENV__ = { VITE_API_BASE: API_BASE };
  server.listen({ onUnhandledRequest: 'error' });
});

beforeEach(() => {
  bodies = [];
  idempotencyHeaders = [];
  randomCalls = 0;
  const storage = {
    getItem: () => null,
    setItem: () => undefined,
    removeItem: () => undefined,
  };
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: storage },
    configurable: true,
  });
  jest.spyOn(crypto, 'randomUUID').mockImplementation(() => {
    randomCalls += 1;
    return `idem-test-${randomCalls}` as unknown as ReturnType<typeof crypto.randomUUID>;
  });
});

afterEach(() => {
  server.resetHandlers();
  jest.restoreAllMocks();
  Reflect.deleteProperty(globalThis, 'window');
});

afterAll(() => {
  server.close();
  (globalThis as ViteEnvGlobal).__VITE_ENV__ = undefined;
});

describe('payTransaction', () => {
  describe('success', () => {
    it('stores the transaction on 201 and moves to step 4 with one request', async () => {
      server.use(respondWith(created));
      const store = readyStore();
      const wait = newWait();
      await pay(store, wait);
      const state = store.getState();
      expect(state.transaction.id).toBe('txn-test-1');
      expect(state.transaction.reference).toBe('ORD-TEST-1');
      expect(state.transaction.card).toEqual({ brand: 'VISA', lastFour: '4242' });
      expect(state.transaction.amounts?.totalInCents).toBe(25_100_000);
      expect(state.transaction.pay).toEqual({ status: 'idle', failure: null });
      expect(state.checkout.step).toBe(4);
      expect(idempotencyHeaders).toEqual([FIRST_ATTEMPT_ID]);
      expect(wait).not.toHaveBeenCalled();
    });

    it('accepts the 200 of an idempotent replay', async () => {
      server.use(respondWith(replayed));
      const store = readyStore();
      await pay(store, newWait());
      expect(store.getState().transaction.id).toBe('txn-test-1');
      expect(store.getState().checkout.step).toBe(4);
    });
  });

  describe('request body', () => {
    it('sends the stored data and no amount property at any depth', async () => {
      server.use(respondWith(created));
      const store = readyStore({ addressLine2: 'Apto 4', postalCode: '110111' });
      await pay(store, newWait());
      expect(bodies).toHaveLength(1);
      expect(bodies[0]).toEqual({
        productId: 'prd-a',
        quantity: 2,
        customerId: 'cus_test_fake',
        delivery: {
          recipientName: 'Ana Pérez',
          phone: '3001234567',
          addressLine1: 'Calle 1 # 2-3',
          addressLine2: 'Apto 4',
          city: 'Bogotá',
          department: 'Bogotá D.C.',
          postalCode: '110111',
        },
        payment: { cardToken: CARD_TOKEN, installments: 3, brand: 'VISA', lastFour: '4242' },
        acceptanceToken: 'acc_test_fake',
        acceptPersonalAuth: 'auth_test_fake',
      });
      expect(collectKeys(bodies[0]).filter((name) => AMOUNT_WORDS.test(name))).toEqual([]);
    });

    it('omits addressLine2 and postalCode when they are empty or blank', async () => {
      server.use(respondWith(created));
      const store = readyStore({ addressLine2: '', postalCode: '   ' });
      await pay(store, newWait());
      const delivery = (bodies[0] as { delivery: Record<string, unknown> }).delivery;
      expect(Object.keys(delivery).sort()).toEqual(
        ['addressLine1', 'city', 'department', 'phone', 'recipientName'].sort(),
      );
      expect(collectKeys(bodies[0]).filter((name) => AMOUNT_WORDS.test(name))).toEqual([]);
    });

    it('fails with provider-error, sends nothing and keeps no attempt when the state is incomplete', async () => {
      const store = createAppStore(undefined, CONFIG);
      store.dispatch(setStep(3));
      await pay(store, newWait());
      const { transaction } = store.getState();
      expect(transaction.pay).toEqual({ status: 'error', failure: 'provider-error' });
      expect(transaction.attempt).toBeNull();
      expect(bodies).toHaveLength(0);
      expect(randomCalls).toBe(0);
    });
  });

  describe('retries with the same key', () => {
    it('resends after a 409 in progress and succeeds with the same key and body', async () => {
      server.use(respondWith(inProgress, created));
      const store = readyStore();
      const wait = newWait();
      await pay(store, wait);
      expect(idempotencyHeaders).toEqual([FIRST_ATTEMPT_ID, FIRST_ATTEMPT_ID]);
      expect(bodies[1]).toEqual(bodies[0]);
      expect(wait).toHaveBeenCalledTimes(1);
      expect(wait).toHaveBeenCalledWith(RETRY_DELAY_MS);
      expect(store.getState().transaction.id).toBe('txn-test-1');
      expect(randomCalls).toBe(1);
    });

    it('resends after a network error and succeeds with the same key', async () => {
      server.use(respondWith(networkError, created));
      const store = readyStore();
      await pay(store, newWait());
      expect(idempotencyHeaders).toEqual([FIRST_ATTEMPT_ID, FIRST_ATTEMPT_ID]);
      expect(store.getState().checkout.step).toBe(4);
    });

    it('resends after a 2xx with an unreadable body and succeeds with the same key', async () => {
      server.use(respondWith(invalidJson, created));
      const store = readyStore();
      const wait = newWait();
      await pay(store, wait);
      expect(idempotencyHeaders).toEqual([FIRST_ATTEMPT_ID, FIRST_ATTEMPT_ID]);
      expect(wait).toHaveBeenCalledWith(1000);
      expect(store.getState().transaction.id).toBe('txn-test-1');
    });

    it('resends after a 5xx without an envelope and succeeds with the same key', async () => {
      server.use(respondWith(serverErrorNoEnvelope, created));
      const store = readyStore();
      await pay(store, newWait());
      expect(idempotencyHeaders).toEqual([FIRST_ATTEMPT_ID, FIRST_ATTEMPT_ID]);
      expect(store.getState().transaction.id).toBe('txn-test-1');
    });

    it('sends exactly 4 requests and waits 3 times 1000 ms on a 5xx without envelope, then fails with network', async () => {
      server.use(respondWith(serverErrorNoEnvelope));
      const store = readyStore();
      const wait = newWait();
      await pay(store, wait);
      expect(bodies).toHaveLength(MAX_RETRIES + 1);
      expect(wait).toHaveBeenCalledTimes(3);
      expect(wait.mock.calls).toEqual([[1000], [1000], [1000]]);
      const { transaction, checkout } = store.getState();
      expect(transaction.pay).toEqual({ status: 'error', failure: { kind: 'network' } });
      expect(transaction.attempt?.key).toBe(FIRST_ATTEMPT_ID);
      expect(transaction.id).toBeNull();
      expect(checkout.step).toBe(3);
    });

    it('fails with network after 3 retries of an unreadable 2xx and keeps the attempt', async () => {
      server.use(respondWith(invalidJson));
      const store = readyStore();
      await pay(store, newWait());
      expect(bodies).toHaveLength(4);
      const { transaction } = store.getState();
      expect(transaction.pay).toEqual({ status: 'error', failure: { kind: 'network' } });
      expect(transaction.attempt?.key).toBe(FIRST_ATTEMPT_ID);
    });

    it('goes to the stuck state after 3 retries of a 409 in progress', async () => {
      server.use(respondWith(inProgress));
      const store = readyStore();
      const wait = newWait();
      await pay(store, wait);
      expect(bodies).toHaveLength(4);
      expect(wait).toHaveBeenCalledTimes(3);
      const { transaction, checkout } = store.getState();
      expect(checkout.step).toBe(4);
      expect(transaction.pollState).toBe('stuck');
      expect(transaction.id).toBeNull();
      expect(transaction.pay).toEqual({ status: 'idle', failure: null });
      expect(transaction.attempt?.key).toBe(FIRST_ATTEMPT_ID);
    });

    it('shares one counter between 409, network and invalid-json: 409, network, 409, network exhausts on the 4th send', async () => {
      server.use(respondWith(inProgress, networkError, inProgress, networkError, created));
      const store = readyStore();
      const wait = newWait();
      await pay(store, wait);
      expect(bodies).toHaveLength(4);
      expect(wait).toHaveBeenCalledTimes(3);
      expect(store.getState().transaction.pay).toEqual({
        status: 'error',
        failure: { kind: 'network' },
      });
      expect(store.getState().transaction.id).toBeNull();
    });

    it('counts an unreadable 2xx in the same counter as 409 and network', async () => {
      server.use(respondWith(invalidJson, inProgress, networkError, inProgress, created));
      const store = readyStore();
      await pay(store, newWait());
      expect(bodies).toHaveLength(4);
      expect(store.getState().checkout.step).toBe(4);
      expect(store.getState().transaction.pollState).toBe('stuck');
    });

    it('sends the same Idempotency-Key header on every request of one attempt', async () => {
      server.use(respondWith(inProgress, networkError, invalidJson, created));
      const store = readyStore();
      await pay(store, newWait());
      expect(idempotencyHeaders).toHaveLength(4);
      expect(new Set(idempotencyHeaders)).toEqual(new Set([FIRST_ATTEMPT_ID]));
      expect(randomCalls).toBe(1);
    });

    it('does not resend when the attempt was reset while waiting', async () => {
      server.use(respondWith(networkError, created));
      const store = readyStore();
      const gate = deferred();
      const wait = jest.fn<Promise<void>, [number]>(() => gate.promise);
      const running = pay(store, wait);
      await new Promise((resolve) => setImmediate(resolve));
      expect(wait).toHaveBeenCalledTimes(1);
      store.dispatch(clearCheckout());
      gate.release();
      await running;
      expect(bodies).toHaveLength(1);
      expect(store.getState().transaction.id).toBeNull();
      expect(store.getState().checkout.step).toBe(1);
    });
  });

  describe('definite failures', () => {
    it('keeps the original ApiError for 409 INSUFFICIENT_STOCK and does not retry', async () => {
      server.use(respondWith(envelope(409, 'INSUFFICIENT_STOCK', ['quantity: available=1'])));
      const store = readyStore();
      const wait = newWait();
      await pay(store, wait);
      const { transaction } = store.getState();
      expect(bodies).toHaveLength(1);
      expect(wait).not.toHaveBeenCalled();
      expect(transaction.pay.status).toBe('error');
      expect(transaction.pay.failure).toEqual({
        kind: 'http',
        status: 409,
        body: {
          statusCode: 409,
          code: 'INSUFFICIENT_STOCK',
          message: 'x',
          details: ['quantity: available=1'],
        },
      });
      expect(transaction.attempt?.key).toBe(FIRST_ATTEMPT_ID);
    });

    it('maps 502 PAYMENT_PROVIDER_ERROR to provider-error and does not retry', async () => {
      server.use(respondWith(envelope(502, 'PAYMENT_PROVIDER_ERROR')));
      const store = readyStore();
      const wait = newWait();
      await pay(store, wait);
      expect(bodies).toHaveLength(1);
      expect(wait).not.toHaveBeenCalled();
      expect(store.getState().transaction.pay).toEqual({
        status: 'error',
        failure: 'provider-error',
      });
    });

    it('mints a new key for the next payment after restartAfterProviderError', async () => {
      server.use(respondWith(envelope(502, 'PAYMENT_PROVIDER_ERROR'), created));
      const store = readyStore();
      await pay(store, newWait());
      store.dispatch(restartAfterProviderError());
      expect(store.getState().transaction.attempt).toBeNull();
      expect(store.getState().checkout.step).toBe(2);
      seedCheckout(store);
      await pay(store, newWait());
      expect(idempotencyHeaders).toEqual([FIRST_ATTEMPT_ID, SECOND_ATTEMPT_ID]);
      expect(store.getState().transaction.id).toBe('txn-test-1');
    });

    it.each([
      [400, 'VALIDATION_ERROR'],
      [404, 'PRODUCT_NOT_FOUND'],
      [413, 'PAYLOAD_TOO_LARGE'],
      [415, 'UNSUPPORTED_MEDIA_TYPE'],
      [422, 'IDEMPOTENCY_KEY_REUSED'],
      [429, 'TOO_MANY_REQUESTS'],
      [500, 'INTERNAL_ERROR'],
    ])(
      'keeps the attempt, re-enables the button and does not retry on %i %s',
      async (status, code) => {
        server.use(respondWith(envelope(status, code)));
        const store = readyStore();
        const wait = newWait();
        await pay(store, wait);
        const { transaction, checkout } = store.getState();
        expect(bodies).toHaveLength(1);
        expect(wait).not.toHaveBeenCalled();
        expect(transaction.pay.status).toBe('error');
        expect(transaction.pay.failure).toMatchObject({ kind: 'http', status });
        expect(transaction.attempt?.key).toBe(FIRST_ATTEMPT_ID);
        expect(checkout.step).toBe(3);
      },
    );
  });

  describe('attempt lifecycle', () => {
    it('reuses the stored key and body on a second press', async () => {
      server.use(respondWith(serverErrorNoEnvelope, serverErrorNoEnvelope, serverErrorNoEnvelope));
      const store = readyStore();
      await pay(store, newWait());
      server.resetHandlers();
      server.use(respondWith(created));
      const firstBody = bodies[0];
      bodies = [];
      idempotencyHeaders = [];
      await pay(store, newWait());
      expect(idempotencyHeaders).toEqual([FIRST_ATTEMPT_ID]);
      expect(bodies[0]).toEqual(firstBody);
      expect(randomCalls).toBe(1);
      expect(store.getState().transaction.id).toBe('txn-test-1');
    });

    it('creates a new key only after attemptReset', async () => {
      server.use(respondWith(envelope(422, 'VALIDATION_ERROR')));
      const store = readyStore();
      await pay(store, newWait());
      await pay(store, newWait());
      expect(idempotencyHeaders).toEqual([FIRST_ATTEMPT_ID, FIRST_ATTEMPT_ID]);
      store.dispatch(attemptReset());
      await pay(store, newWait());
      expect(idempotencyHeaders).toEqual([FIRST_ATTEMPT_ID, FIRST_ATTEMPT_ID, SECOND_ATTEMPT_ID]);
      expect(randomCalls).toBe(2);
    });

    it('sends a single request for a synchronous double press', async () => {
      server.use(respondWith(created));
      const store = readyStore();
      const wait = newWait();
      const first = pay(store, wait);
      const second = pay(store, wait);
      await Promise.all([first, second]);
      expect(bodies).toHaveLength(1);
      expect(randomCalls).toBe(1);
    });

    it('does nothing while a payment is already pending', async () => {
      const store = readyStore();
      store.dispatch(payStarted());
      await pay(store, newWait());
      expect(bodies).toHaveLength(0);
      expect(store.getState().transaction.attempt).toBeNull();
    });
  });

  describe('late responses after a reset', () => {
    async function lateResponseAfter(reset: () => ReturnType<typeof clearCheckout>) {
      const gate = deferred();
      const arrived = deferred();
      server.use(
        http.post(CREATE_URL, async () => {
          arrived.release();
          await gate.promise;
          return HttpResponse.json(transactionResponse, { status: 201 });
        }),
      );
      const store = readyStore();
      const running = pay(store, newWait());
      await arrived.promise;
      store.dispatch(reset());
      const afterReset = store.getState();
      gate.release();
      await running;
      return { store, afterReset };
    }

    it('ignores a response that arrives after clearCheckout', async () => {
      const { store, afterReset } = await lateResponseAfter(clearCheckout);
      expect(store.getState().transaction.id).toBeNull();
      expect(store.getState().checkout.step).toBe(1);
      expect(store.getState().transaction.pay).toEqual({ status: 'idle', failure: null });
      expect(store.getState()).toEqual(afterReset);
    });

    it('ignores a response that arrives after restartAfterProviderError', async () => {
      const { store, afterReset } = await lateResponseAfter(
        restartAfterProviderError as unknown as typeof clearCheckout,
      );
      expect(store.getState().transaction.id).toBeNull();
      expect(store.getState().checkout.step).toBe(2);
      expect(store.getState().transaction.pay).toEqual({ status: 'idle', failure: null });
      expect(store.getState()).toEqual(afterReset);
    });
  });
});

describe('retryPendingCreate', () => {
  it('resends the stored attempt once with the same key and body and stores the transaction on 201', async () => {
    const store = await stuckStore();
    const storedBody = store.getState().transaction.attempt?.body;
    server.use(respondWith(created));
    await store.dispatch(retryPendingCreate());
    expect(idempotencyHeaders).toEqual([FIRST_ATTEMPT_ID]);
    expect(bodies[0]).toEqual(storedBody);
    expect(store.getState().transaction.id).toBe('txn-test-1');
    expect(store.getState().transaction.pay).toEqual({ status: 'idle', failure: null });
    expect(store.getState().checkout.step).toBe(4);
    expect(randomCalls).toBe(1);
  });

  it('stores the transaction on a 200 replay', async () => {
    const store = await stuckStore();
    server.use(respondWith(replayed));
    await store.dispatch(retryPendingCreate());
    expect(store.getState().transaction.id).toBe('txn-test-1');
  });

  it('keeps the stuck state on another 409 and does not loop', async () => {
    const store = await stuckStore();
    server.use(respondWith(inProgress));
    await store.dispatch(retryPendingCreate());
    expect(bodies).toHaveLength(1);
    const { transaction, checkout } = store.getState();
    expect(transaction.pollState).toBe('stuck');
    expect(transaction.id).toBeNull();
    expect(transaction.pay).toEqual({ status: 'idle', failure: null });
    expect(checkout.step).toBe(4);
  });

  it('keeps the stuck state on a network error', async () => {
    const store = await stuckStore();
    server.use(respondWith(networkError));
    await store.dispatch(retryPendingCreate());
    expect(bodies).toHaveLength(1);
    expect(store.getState().transaction.pollState).toBe('stuck');
    expect(store.getState().checkout.step).toBe(4);
    expect(store.getState().transaction.attempt?.key).toBe(FIRST_ATTEMPT_ID);
  });

  it('returns to step 3 with provider-error on a 502', async () => {
    const store = await stuckStore();
    server.use(respondWith(envelope(502, 'PAYMENT_PROVIDER_ERROR')));
    await store.dispatch(retryPendingCreate());
    expect(store.getState().transaction.pay).toEqual({
      status: 'error',
      failure: 'provider-error',
    });
    expect(store.getState().checkout.step).toBe(3);
  });

  it('returns to step 3 with the original error on 409 INSUFFICIENT_STOCK without retrying', async () => {
    const store = await stuckStore();
    server.use(respondWith(envelope(409, 'INSUFFICIENT_STOCK', ['quantity: available=1'])));
    await store.dispatch(retryPendingCreate());
    expect(bodies).toHaveLength(1);
    expect(store.getState().transaction.pay.failure).toMatchObject({ kind: 'http', status: 409 });
    expect(store.getState().checkout.step).toBe(3);
  });

  it('does nothing when there is no attempt', async () => {
    const store = readyStore();
    await store.dispatch(retryPendingCreate());
    expect(bodies).toHaveLength(0);
    expect(store.getState().transaction.pay).toEqual({ status: 'idle', failure: null });
  });

  it('does nothing while a payment is pending', async () => {
    const store = await stuckStore();
    store.dispatch(payStarted());
    await store.dispatch(retryPendingCreate());
    expect(bodies).toHaveLength(0);
    expect(store.getState().transaction.pay.status).toBe('pending');
  });

  it('does nothing when the transaction already has an id', async () => {
    server.use(respondWith(created));
    const store = readyStore();
    await pay(store, newWait());
    bodies = [];
    await store.dispatch(retryPendingCreate());
    expect(bodies).toHaveLength(0);
  });

  it('ignores a response that arrives after the attempt was reset', async () => {
    const store = await stuckStore();
    const gate = deferred();
    const arrived = deferred();
    server.use(
      http.post(CREATE_URL, async () => {
        arrived.release();
        await gate.promise;
        return HttpResponse.json(transactionResponse, { status: 201 });
      }),
    );
    const running = store.dispatch(retryPendingCreate());
    await arrived.promise;
    store.dispatch(clearCheckout());
    const afterReset = store.getState();
    gate.release();
    await running;
    expect(store.getState()).toEqual(afterReset);
    expect(store.getState().transaction.id).toBeNull();
    expect(store.getState().checkout.step).toBe(1);
  });
});

describe('attemptCreate', () => {
  it('stops resending when isCurrent turns false after a wait', async () => {
    const store = readyStore();
    const attempt = { key: FIRST_ATTEMPT_ID, body: readyBody(store) };
    server.use(respondWith(networkError, created));
    const wait = newWait();
    const result = await attemptCreate(attempt.body, attempt.key, 0, wait, () => false);
    expect(result.isErr()).toBe(true);
    expect(wait).toHaveBeenCalledTimes(1);
    expect(bodies).toHaveLength(1);
  });
});

describe('isUnknownOutcome', () => {
  const cases: [string, ApiError, boolean][] = [
    ['a network error', { kind: 'network' }, true],
    ['a 2xx with an unreadable body', { kind: 'invalid-json', status: 201 }, true],
    ['a 5xx with a text body', { kind: 'http', status: 503, body: 'Bad gateway' }, true],
    ['a 5xx with a non-envelope JSON body', { kind: 'http', status: 500, body: { a: 1 } }, true],
    [
      'a 500 with an Error_Envelope',
      {
        kind: 'http',
        status: 500,
        body: { statusCode: 500, code: 'INTERNAL_ERROR', message: 'x', details: [] },
      },
      false,
    ],
    ['a 4xx without envelope', { kind: 'http', status: 404, body: 'Not found' }, false],
  ];
  it.each(cases)('is %s -> %s', (_label, error, expected) => {
    expect(isUnknownOutcome(error)).toBe(expected);
  });
});
