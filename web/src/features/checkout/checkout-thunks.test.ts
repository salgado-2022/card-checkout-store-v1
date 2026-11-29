/**
 * @jest-environment node
 */
// msw v2 needs the Fetch API globals, which the node test environment provides.
import type { UnknownAction } from '@reduxjs/toolkit';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import type { AppConfig } from '../../app/config';
import { createAppStore } from '../../app/store';
import type { CardData } from '../../shared/payment/tokenize-card';
import type { CreateTransactionBody, CustomerDraft } from '../../shared/api/types';
import { attemptStarted } from '../transaction/transaction-slice';
import { closeCardModal, setStep, type SubmitError } from './checkout-slice';
import { submitCardModal } from './checkout-thunks';

type ViteEnvGlobal = { __VITE_ENV__?: Record<string, string> };

const API_BASE = 'https://api.test/api/v1';
const PAYMENT_API_URL = 'https://pay.test/v1';
const CONFIG: AppConfig = {
  apiBase: API_BASE,
  paymentApiUrl: PAYMENT_API_URL,
  paymentPublicKey: 'pub_test_fake',
};
const CARD_TOKEN = 'tok_test_fake';
const FIXED_NOW = 1_700_000_000_000;

const VISA_NUMBER = '4242424242424242';
const VISA_SPACED = '4242 4242 4242 4242';
const MASTERCARD_NUMBER = '5555555555554444';
const CARD_CVC = '918';
const CARD_HOLDER = 'Carlos Quimbaya';

const card: CardData = {
  number: VISA_NUMBER,
  cvc: CARD_CVC,
  expMonth: '12',
  expYear: '30',
  holder: CARD_HOLDER,
};
const customer: CustomerDraft = {
  fullName: 'Ana Pérez',
  email: 'ana@example.com',
  phone: '3001234567',
  documentType: 'CC',
  documentNumber: '1234567890',
};
const form = { customer, installments: 3 };

const acceptanceTokens = {
  acceptanceToken: { token: 'acc_test_fake', permalink: 'https://legal.test/terms' },
  acceptPersonalAuth: { token: 'auth_test_fake', permalink: 'https://legal.test/privacy' },
};
const fees = { currency: 'COP', baseFeeInCents: 300000, deliveryFeeInCents: 800000 };
const customerResponse = {
  ...customer,
  id: '01HZX0000000000000000000CU',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};
const previousAttempt: { key: string; body: CreateTransactionBody } = {
  key: 'test-key-0001',
  body: {
    productId: '01HZX0000000000000000000PR',
    quantity: 1,
    customerId: customerResponse.id,
    delivery: {
      recipientName: 'Ana Pérez',
      phone: '3001234567',
      addressLine1: 'Calle 1 # 2-3',
      city: 'Bogotá',
      department: 'Bogotá D.C.',
    },
    payment: { cardToken: 'tok_old_fake', installments: 1, brand: 'VISA', lastFour: '1111' },
    acceptanceToken: 'acc_old_fake',
    acceptPersonalAuth: 'auth_old_fake',
  },
};

const server = setupServer();
let requestCount = 0;
let tokenizeBodies: unknown[] = [];
let storageEntries: Map<string, string>;

type Handler = ReturnType<typeof http.get>;
const tokenizeOk = (): Handler =>
  http.post(`${PAYMENT_API_URL}/tokens/cards`, async ({ request }) => {
    tokenizeBodies.push(await request.json());
    return HttpResponse.json({ status: 'CREATED', data: { id: CARD_TOKEN } }, { status: 201 });
  });
const tokenizeStatus = (status: number): Handler =>
  http.post(`${PAYMENT_API_URL}/tokens/cards`, async ({ request }) => {
    tokenizeBodies.push(await request.json());
    return HttpResponse.json({ error: {} }, { status });
  });
const acceptanceOk = (): Handler =>
  http.get(`${API_BASE}/acceptance-tokens`, () => HttpResponse.json(acceptanceTokens));
const feesOk = (): Handler => http.get(`${API_BASE}/fees`, () => HttpResponse.json(fees));
const customersOk = (): Handler =>
  http.post(`${API_BASE}/customers`, () => HttpResponse.json(customerResponse, { status: 201 }));
const happyHandlers = (): Handler[] => [tokenizeOk(), acceptanceOk(), feesOk(), customersOk()];

const failures = {
  'acceptance-tokens': (kind: 'network' | '429'): Handler =>
    http.get(`${API_BASE}/acceptance-tokens`, () => failure(kind)),
  fees: (kind: 'network' | '429'): Handler => http.get(`${API_BASE}/fees`, () => failure(kind)),
  customers: (kind: 'network' | '429'): Handler =>
    http.post(`${API_BASE}/customers`, () => failure(kind)),
};
const tooManyBody = { statusCode: 429, code: 'TOO_MANY_REQUESTS', message: 'x', details: [] };
function failure(kind: 'network' | '429'): Response {
  return kind === 'network'
    ? HttpResponse.error()
    : HttpResponse.json(tooManyBody, { status: 429 });
}

function newStore(options: { withConfig: boolean } = { withConfig: true }) {
  const store = createAppStore(undefined, options.withConfig ? CONFIG : undefined);
  store.dispatch(setStep(2));
  return store;
}

// Runs the thunk with a dispatch that records every action it creates, then forwards it.
async function runWithSpy(store: ReturnType<typeof newStore>, cardData: CardData = card) {
  const actions: UnknownAction[] = [];
  const spyDispatch = ((action: UnknownAction) => {
    actions.push(action);
    return store.dispatch(action);
  }) as typeof store.dispatch;
  const result = await submitCardModal(cardData, form)(spyDispatch, store.getState, CONFIG);
  return { result, actions };
}

const actionTypes = (actions: UnknownAction[]): string[] => actions.map((a) => a.type);

function expectNoCardData(value: unknown, number: string = VISA_NUMBER): void {
  const text = JSON.stringify(value) ?? '';
  expect(text).not.toContain(number);
  expect(text).not.toContain(VISA_SPACED);
  expect(text).not.toContain(CARD_CVC);
  expect(text).not.toContain(CARD_HOLDER);
}

beforeAll(() => {
  (globalThis as ViteEnvGlobal).__VITE_ENV__ = { VITE_API_BASE: API_BASE };
  server.events.on('request:start', () => {
    requestCount += 1;
  });
  server.listen({ onUnhandledRequest: 'error' });
});

beforeEach(() => {
  requestCount = 0;
  tokenizeBodies = [];
  storageEntries = new Map<string, string>();
  const storage = {
    getItem: (key: string) => storageEntries.get(key) ?? null,
    setItem: (key: string, value: string) => void storageEntries.set(key, value),
    removeItem: (key: string) => void storageEntries.delete(key),
  };
  Object.defineProperty(globalThis, 'window', {
    value: { localStorage: storage },
    configurable: true,
  });
  jest.spyOn(Date, 'now').mockReturnValue(FIXED_NOW);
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

describe('submitCardModal', () => {
  describe('success', () => {
    it('stores the token, tokens, fees and customer, moves to step 3 and returns Ok', async () => {
      server.use(...happyHandlers());
      const store = newStore();

      const result = await store.dispatch(submitCardModal(card, form));

      expect(result.isOk()).toBe(true);
      const state = store.getState().checkout;
      expect(state.step).toBe(3);
      expect(state.cardToken).toBe(CARD_TOKEN);
      expect(state.acceptanceTokens).toEqual(acceptanceTokens);
      expect(state.fees).toEqual(fees);
      expect(state.customerId).toBe(customerResponse.id);
      expect(state.installments).toBe(3);
      expect(state.submit).toEqual({ status: 'idle', error: null });
    });

    it('stores a VISA card summary with the last four digits', async () => {
      server.use(...happyHandlers());
      const store = newStore();

      await store.dispatch(submitCardModal(card, form));

      expect(store.getState().checkout.cardSummary).toEqual({ brand: 'VISA', lastFour: '4242' });
    });

    it('stores a MASTERCARD card summary', async () => {
      server.use(...happyHandlers());
      const store = newStore();

      const result = await store.dispatch(
        submitCardModal({ ...card, number: MASTERCARD_NUMBER }, form),
      );

      expect(result.isOk()).toBe(true);
      expect(store.getState().checkout.cardSummary).toEqual({
        brand: 'MASTERCARD',
        lastFour: '4444',
      });
    });

    it('takes the installments from the form', async () => {
      server.use(...happyHandlers());
      const store = newStore();

      await store.dispatch(submitCardModal(card, { customer, installments: 36 }));

      expect(store.getState().checkout.installments).toBe(36);
    });

    it('sends the card number with digits only to tokenization when it has spaces', async () => {
      server.use(...happyHandlers());
      const store = newStore();

      const result = await store.dispatch(submitCardModal({ ...card, number: VISA_SPACED }, form));

      expect(result.isOk()).toBe(true);
      expect(tokenizeBodies).toEqual([
        {
          number: VISA_NUMBER,
          cvc: CARD_CVC,
          exp_month: '12',
          exp_year: '30',
          card_holder: CARD_HOLDER,
        },
      ]);
      expect(store.getState().checkout.cardSummary).toEqual({ brand: 'VISA', lastFour: '4242' });
    });

    it('dispatches submitStarted, submitSucceeded and attemptReset in that order', async () => {
      server.use(...happyHandlers());
      const { actions } = await runWithSpy(newStore());

      expect(actionTypes(actions)).toEqual([
        'checkout/submitStarted',
        'checkout/submitSucceeded',
        'transaction/attemptReset',
      ]);
    });

    it('builds the submitSucceeded payload from explicit fields only', async () => {
      server.use(...happyHandlers());
      const { actions } = await runWithSpy(newStore());

      const succeeded = actions.find((a) => a.type === 'checkout/submitSucceeded');
      expect(succeeded?.payload).toEqual({
        cardToken: CARD_TOKEN,
        acceptanceTokens,
        fees,
        customerId: customerResponse.id,
        cardSummary: { brand: 'VISA', lastFour: '4242' },
        installments: 3,
      });
    });

    it('clears a previous payment attempt', async () => {
      server.use(...happyHandlers());
      const store = newStore();
      store.dispatch(attemptStarted(previousAttempt));

      await store.dispatch(submitCardModal(card, form));

      expect(store.getState().transaction.attempt).toBeNull();
    });

    it('goes through pending before it succeeds', async () => {
      server.use(...happyHandlers());
      const store = newStore();
      const statuses: string[] = [store.getState().checkout.submit.status];
      const unsubscribe = store.subscribe(() => {
        statuses.push(store.getState().checkout.submit.status);
      });

      await store.dispatch(submitCardModal(card, form));
      unsubscribe();

      expect(statuses).toContain('pending');
      expect(statuses[statuses.length - 1]).toBe('idle');
    });
  });

  describe('tokenization failures', () => {
    it('maps a provider 422 to provider-rejected', async () => {
      server.use(tokenizeStatus(422));
      const store = newStore();

      const result = await store.dispatch(submitCardModal(card, form));

      expect(result._unsafeUnwrapErr()).toBe('provider-rejected');
      expect(store.getState().checkout.submit).toEqual({
        status: 'error',
        error: 'provider-rejected',
      });
      expect(store.getState().checkout.step).toBe(2);
    });

    it('maps a provider 500 to provider-error', async () => {
      server.use(tokenizeStatus(500));
      const store = newStore();

      const result = await store.dispatch(submitCardModal(card, form));

      expect(result._unsafeUnwrapErr()).toBe('provider-error');
      expect(store.getState().checkout.submit).toEqual({
        status: 'error',
        error: 'provider-error',
      });
    });

    it('returns Err instead of rejecting when the tokenization request fails', async () => {
      server.use(http.post(`${PAYMENT_API_URL}/tokens/cards`, () => HttpResponse.error()));
      const store = newStore();

      const result = await store.dispatch(submitCardModal(card, form));

      expect(result._unsafeUnwrapErr()).toBe('provider-error');
    });

    it('makes no acceptance, fees or customers request when tokenization fails', async () => {
      server.use(tokenizeStatus(422));
      const store = newStore();

      await store.dispatch(submitCardModal(card, form));

      expect(requestCount).toBe(1);
    });

    it.each([422, 500])('leaves the previous attempt intact on a %i failure', async (status) => {
      server.use(tokenizeStatus(status));
      const store = newStore();
      store.dispatch(attemptStarted(previousAttempt));

      await store.dispatch(submitCardModal(card, form));

      expect(store.getState().transaction.attempt).toEqual(previousAttempt);
    });

    it('does not dispatch attemptReset on failure', async () => {
      server.use(tokenizeStatus(422));
      const { actions } = await runWithSpy(newStore());

      expect(actionTypes(actions)).toEqual(['checkout/submitStarted', 'checkout/submitFailed']);
    });
  });

  describe('API failures', () => {
    const endpointNames = ['acceptance-tokens', 'fees', 'customers'] as const;
    const kinds = ['network', '429'] as const;

    describe.each(endpointNames)('%s', (name) => {
      it.each(kinds)('returns the ApiError untouched on %s', async (kind) => {
        // msw matches the first handler, and `use` prepends: the failing one goes first.
        server.use(failures[name](kind), ...happyHandlers());
        const store = newStore();
        store.dispatch(attemptStarted(previousAttempt));

        const result = await store.dispatch(submitCardModal(card, form));

        const expected: SubmitError =
          kind === 'network'
            ? { kind: 'network' }
            : { kind: 'http', status: 429, body: tooManyBody };
        expect(result._unsafeUnwrapErr()).toEqual(expected);
        const state = store.getState();
        expect(state.checkout.submit).toEqual({ status: 'error', error: expected });
        expect(state.checkout.step).toBe(2);
        expect(state.checkout.cardToken).toBeNull();
        expect(state.transaction.attempt).toEqual(previousAttempt);
      });
    });

    it('maps a 500 from fees to an http ApiError', async () => {
      server.use(
        http.get(`${API_BASE}/fees`, () =>
          HttpResponse.json({ code: 'INTERNAL_ERROR' }, { status: 500 }),
        ),
        ...happyHandlers(),
      );
      const store = newStore();

      const result = await store.dispatch(submitCardModal(card, form));

      expect(result._unsafeUnwrapErr()).toEqual({
        kind: 'http',
        status: 500,
        body: { code: 'INTERNAL_ERROR' },
      });
    });
  });

  describe('retry', () => {
    it('tokenizes again when a failed submit is retried', async () => {
      const store = newStore();
      server.use(tokenizeStatus(500));
      const first = await store.dispatch(submitCardModal(card, form));
      server.use(...happyHandlers());

      const second = await store.dispatch(submitCardModal(card, form));

      expect(first.isErr()).toBe(true);
      expect(second.isOk()).toBe(true);
      expect(tokenizeBodies).toHaveLength(2);
      expect(store.getState().checkout.step).toBe(3);
    });
  });

  describe('missing config or brand', () => {
    it('returns provider-error and makes no request without a config', async () => {
      const store = newStore({ withConfig: false });
      store.dispatch(attemptStarted(previousAttempt));

      const result = await store.dispatch(submitCardModal(card, form));

      expect(result._unsafeUnwrapErr()).toBe('provider-error');
      expect(requestCount).toBe(0);
      expect(store.getState().checkout.submit).toEqual({
        status: 'error',
        error: 'provider-error',
      });
      expect(store.getState().transaction.attempt).toEqual(previousAttempt);
    });

    it('returns provider-error and makes no request when the brand is unknown', async () => {
      const store = newStore();
      store.dispatch(attemptStarted(previousAttempt));
      const spied = await runWithSpy(store, { ...card, number: '378282246310005' });

      expect(spied.result._unsafeUnwrapErr()).toBe('provider-error');
      expect(requestCount).toBe(0);
      expect(actionTypes(spied.actions)).toEqual([
        'checkout/submitStarted',
        'checkout/submitFailed',
      ]);
      expect(store.getState().transaction.attempt).toEqual(previousAttempt);
    });
  });

  describe('late responses', () => {
    it('does not navigate or reset the attempt when the modal closed during the submit', async () => {
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      server.use(
        http.post(`${PAYMENT_API_URL}/tokens/cards`, async () => {
          await gate;
          return HttpResponse.json({ data: { id: CARD_TOKEN } }, { status: 201 });
        }),
        acceptanceOk(),
        feesOk(),
        customersOk(),
      );
      const store = newStore();
      store.dispatch(attemptStarted(previousAttempt));

      const pending = store.dispatch(submitCardModal(card, form));
      store.dispatch(closeCardModal());
      release();
      const result = await pending;

      expect(result.isOk()).toBe(true);
      const state = store.getState();
      expect(state.checkout.step).toBe(1);
      expect(state.checkout.cardToken).toBeNull();
      expect(state.checkout.submit).toEqual({ status: 'idle', error: null });
      expect(state.transaction.attempt).toEqual(previousAttempt);
    });

    it('ignores the late answer of an older submit after the modal is closed and reopened', async () => {
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let tokenizeCalls = 0;
      server.use(
        http.post(`${PAYMENT_API_URL}/tokens/cards`, async () => {
          tokenizeCalls += 1;
          if (tokenizeCalls === 1) await gate;
          return HttpResponse.json(
            { data: { id: `tok_test_fake_${tokenizeCalls}` } },
            { status: 201 },
          );
        }),
        acceptanceOk(),
        feesOk(),
        http.post(`${API_BASE}/customers`, async ({ request }) => {
          const body = (await request.json()) as CustomerDraft;
          const id = body.email === 'old@example.com' ? 'customer-old' : 'customer-new';
          return HttpResponse.json({ ...customerResponse, ...body, id }, { status: 201 });
        }),
      );
      const store = newStore();

      const older = store.dispatch(
        submitCardModal(card, { ...form, customer: { ...customer, email: 'old@example.com' } }),
      );
      store.dispatch(closeCardModal());
      store.dispatch(setStep(2));
      await store.dispatch(submitCardModal(card, form));
      release();
      await older;

      const state = store.getState();
      expect(state.checkout.customerId).toBe('customer-new');
      expect(state.checkout.cardToken).toBe('tok_test_fake_2');
      expect(state.checkout.step).toBe(3);
    });

    it('does not record a late failure after the modal closed', async () => {
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      server.use(
        http.post(`${PAYMENT_API_URL}/tokens/cards`, async () => {
          await gate;
          return HttpResponse.json({ error: {} }, { status: 422 });
        }),
      );
      const store = newStore();

      const pending = store.dispatch(submitCardModal(card, form));
      store.dispatch(closeCardModal());
      release();
      const result = await pending;

      expect(result._unsafeUnwrapErr()).toBe('provider-rejected');
      expect(store.getState().checkout.submit).toEqual({ status: 'idle', error: null });
    });
  });

  describe('card data never leaves the thunk', () => {
    it.each([
      ['without spaces', VISA_NUMBER],
      ['with spaces', VISA_SPACED],
    ])('keeps number %s out of actions, state, storage and the Result', async (_label, number) => {
      server.use(...happyHandlers());
      const store = newStore();

      const { result, actions } = await runWithSpy(store, { ...card, number });

      expect(result.isOk()).toBe(true);
      expectNoCardData(actions);
      expectNoCardData(store.getState());
      expectNoCardData(result);
      expect(storageEntries.size).toBeGreaterThan(0);
      expectNoCardData([...storageEntries.values()]);
    });

    it('keeps the card token out of localStorage', async () => {
      server.use(...happyHandlers());
      const store = newStore();

      await store.dispatch(submitCardModal(card, form));

      expect(storageEntries.size).toBeGreaterThan(0);
      expect(JSON.stringify([...storageEntries.values()])).not.toContain(CARD_TOKEN);
    });

    it('keeps card data out of actions and the Result on a failed submit', async () => {
      server.use(tokenizeStatus(422));
      const store = newStore();

      const { result, actions } = await runWithSpy(store);

      expectNoCardData(actions);
      expectNoCardData(store.getState());
      expectNoCardData(result);
    });

    it('keeps MasterCard data out of actions and state', async () => {
      server.use(...happyHandlers());
      const store = newStore();

      const { actions } = await runWithSpy(store, { ...card, number: MASTERCARD_NUMBER });

      expectNoCardData(actions, MASTERCARD_NUMBER);
      expectNoCardData(store.getState(), MASTERCARD_NUMBER);
    });
  });
});
