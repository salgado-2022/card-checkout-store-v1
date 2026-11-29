/**
 * @jest-environment node
 */
// msw v2 needs the Fetch API globals, which the node test environment provides.
import type { ThunkDispatch, UnknownAction } from '@reduxjs/toolkit';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { err, ok } from 'neverthrow';
import type { AppConfig } from '../../app/config';
import { createAppStore, type RootState, type ThunkExtraArgument } from '../../app/store';
import type { ApiError } from '../../shared/api/client';
import type { TransactionDetailResponse, TransactionStatus } from '../../shared/api/types';
import {
  abortableDelay,
  isFinalStatus,
  MAX_POLLS,
  nextPollOutcome,
  POLL_INTERVAL_MS,
  startPolling,
  type PollDelay,
} from './transaction-thunks';

type ViteEnvGlobal = { __VITE_ENV__?: Record<string, string> };
type Step = () => Response | Promise<Response>;

const API_BASE = 'https://api.test/api/v1';
const CONFIG: AppConfig = {
  apiBase: API_BASE,
  paymentApiUrl: 'https://pay.test/v1',
  paymentPublicKey: 'pub_test_fake',
};
const TRANSACTION_ID = 'txn-test-1';
const GET_URL = `${API_BASE}/transactions/:id`;
const CREATE_URL = `${API_BASE}/transactions`;
const FINAL_STATUSES: readonly TransactionStatus[] = ['APPROVED', 'DECLINED', 'VOIDED', 'ERROR'];

function detail(status: TransactionStatus, statusReason?: string): TransactionDetailResponse {
  return {
    id: TRANSACTION_ID,
    reference: 'ORD-TEST-1',
    status,
    ...(statusReason === undefined ? {} : { statusReason }),
    amounts: {
      currency: 'COP',
      subtotalInCents: 24_000_000,
      baseFeeInCents: 300_000,
      deliveryFeeInCents: 800_000,
      totalInCents: 25_100_000,
    },
    deliveryId: 'dlv-test-1',
    card: { brand: 'VISA', lastFour: '4242' },
    productId: 'prd-test-1',
    quantity: 2,
    installments: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:10.000Z',
  };
}

const pending: Step = () => HttpResponse.json(detail('PENDING'));
const withStatus =
  (status: TransactionStatus, statusReason?: string): Step =>
  () =>
    HttpResponse.json(detail(status, statusReason));
const networkError: Step = () => HttpResponse.error();
const envelope =
  (status: number, code: string): Step =>
  () =>
    HttpResponse.json({ statusCode: status, code, message: 'x', details: [] }, { status });
const serverError = envelope(500, 'INTERNAL_ERROR');
const tooManyRequests = envelope(429, 'TOO_MANY_REQUESTS');
const forbiddenOrigin = envelope(403, 'FORBIDDEN_ORIGIN');
const routeNotFound = envelope(404, 'ROUTE_NOT_FOUND');
const notFound = envelope(404, 'TRANSACTION_NOT_FOUND');

const server = setupServer();
let getTimes: number[];
let postCalls: number;
let actions: UnknownAction[];

// Serves the steps in order; the last one repeats. Records the (fake) time of every GET.
function respondWith(...steps: Step[]): void {
  let index = 0;
  server.use(
    http.get(GET_URL, () => {
      getTimes.push(Date.now());
      const step = steps[Math.min(index, steps.length - 1)];
      index += 1;
      return step();
    }),
  );
}

function repeat(step: Step, times: number): Step[] {
  return Array.from({ length: times }, () => step);
}

function newStore() {
  return createAppStore(undefined, CONFIG);
}

type TestStore = ReturnType<typeof newStore>;
type TestDispatch = ThunkDispatch<RootState, ThunkExtraArgument, UnknownAction>;

// Runs the thunk while recording every plain action it dispatches.
function run(
  store: TestStore,
  signal: AbortSignal,
  options: { delay?: PollDelay } = {},
  id = TRANSACTION_ID,
): Promise<void> {
  const recording = ((action: UnknownAction) => {
    actions.push(action);
    return store.dispatch(action);
  }) as unknown as TestDispatch;
  return startPolling(id, signal, options)(recording, store.getState, CONFIG);
}

const actionTypes = () => actions.map((action) => action.type);
const settledPayloads = () =>
  actions.filter((action) => action.type === 'transaction/pollSettled').map((a) => a.payload);

// Lets the in-flight request and the following microtasks finish without moving the clock.
const flush = () => jest.advanceTimersByTimeAsync(0);
const elapse = (ms: number) => jest.advanceTimersByTimeAsync(ms);

beforeAll(() => {
  (globalThis as ViteEnvGlobal).__VITE_ENV__ = { VITE_API_BASE: API_BASE };
  server.listen({ onUnhandledRequest: 'error' });
});

beforeEach(() => {
  getTimes = [];
  postCalls = 0;
  actions = [];
  Object.defineProperty(globalThis, 'window', {
    value: {
      localStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
    },
    configurable: true,
  });
  server.use(
    http.post(CREATE_URL, () => {
      postCalls += 1;
      return HttpResponse.json({}, { status: 201 });
    }),
  );
  jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] });
});

afterEach(() => {
  jest.useRealTimers();
  server.resetHandlers();
  Reflect.deleteProperty(globalThis, 'window');
});

afterAll(() => {
  server.close();
  (globalThis as ViteEnvGlobal).__VITE_ENV__ = undefined;
});

describe('nextPollOutcome (pure, no timers)', () => {
  const failures: [string, ApiError][] = [
    ['network error', { kind: 'network' }],
    ['5xx with envelope', { kind: 'http', status: 500, body: { code: 'INTERNAL_ERROR' } }],
    ['5xx without envelope', { kind: 'http', status: 503, body: 'Bad gateway' }],
    ['429', { kind: 'http', status: 429, body: { code: 'TOO_MANY_REQUESTS' } }],
    ['403', { kind: 'http', status: 403, body: { code: 'FORBIDDEN_ORIGIN' } }],
    ['404 with another code', { kind: 'http', status: 404, body: { code: 'ROUTE_NOT_FOUND' } }],
    ['404 with a body that is not an envelope', { kind: 'http', status: 404, body: 'nope' }],
    ['invalid JSON', { kind: 'invalid-json', status: 200 }],
  ];

  it.each(failures)('counts %s as one poll and continues', (_name, error) => {
    expect(nextPollOutcome(err(error), 0)).toEqual({ kind: 'continue' });
    expect(nextPollOutcome(err(error), MAX_POLLS - 2)).toEqual({ kind: 'continue' });
  });

  it.each(failures)('turns %s on the 30th poll into stuck without detail', (_name, error) => {
    expect(nextPollOutcome(err(error), MAX_POLLS - 1)).toEqual({ kind: 'stuck' });
  });

  it('stops at once on 404 TRANSACTION_NOT_FOUND, even on the first poll', () => {
    const error: ApiError = {
      kind: 'http',
      status: 404,
      body: { statusCode: 404, code: 'TRANSACTION_NOT_FOUND', message: 'x', details: [] },
    };
    expect(nextPollOutcome(err(error), 0)).toEqual({ kind: 'not-found' });
    expect(nextPollOutcome(err(error), MAX_POLLS - 1)).toEqual({ kind: 'not-found' });
  });

  it('continues on PENDING until the 30th poll, which is stuck and keeps the detail', () => {
    const result = ok(detail('PENDING'));
    expect(nextPollOutcome(result, 0)).toEqual({ kind: 'continue', detail: detail('PENDING') });
    expect(nextPollOutcome(result, MAX_POLLS - 2)).toMatchObject({ kind: 'continue' });
    expect(nextPollOutcome(result, MAX_POLLS - 1)).toEqual({
      kind: 'stuck',
      detail: detail('PENDING'),
    });
  });

  it.each(FINAL_STATUSES)('returns final for %s, also on the 30th poll', (status) => {
    expect(nextPollOutcome(ok(detail(status)), 0)).toEqual({
      kind: 'final',
      detail: detail(status),
    });
    expect(nextPollOutcome(ok(detail(status)), MAX_POLLS - 1)).toMatchObject({ kind: 'final' });
  });

  it('isFinalStatus is false only for PENDING', () => {
    expect(isFinalStatus('PENDING')).toBe(false);
    expect(FINAL_STATUSES.every(isFinalStatus)).toBe(true);
  });
});

describe('startPolling', () => {
  describe('final statuses', () => {
    it('settles as final on APPROVED after one PENDING poll', async () => {
      respondWith(pending, withStatus('APPROVED'));
      const store = newStore();
      const done = run(store, new AbortController().signal);

      await flush();
      expect(store.getState().transaction.pollState).toBe('polling');
      expect(getTimes).toHaveLength(1);

      await elapse(POLL_INTERVAL_MS);
      await done;

      expect(getTimes).toHaveLength(2);
      const state = store.getState().transaction;
      expect(state.pollState).toBe('settled');
      expect(state.status).toBe('APPROVED');
      expect(state.amounts?.totalInCents).toBe(25_100_000);
      expect(state.card).toEqual({ brand: 'VISA', lastFour: '4242' });
      expect(actionTypes()).toEqual([
        'transaction/pollStarted',
        'transaction/pollTicked',
        'transaction/pollSettled',
      ]);
      expect(jest.getTimerCount()).toBe(0);
    });

    it.each(['DECLINED', 'VOIDED', 'ERROR'] as const)(
      'stores %s with its statusReason as received',
      async (status) => {
        respondWith(withStatus(status, 'Fondos insuficientes'));
        const store = newStore();
        const done = run(store, new AbortController().signal);

        await flush();
        await done;

        const state = store.getState().transaction;
        expect(state.pollState).toBe('settled');
        expect(state.status).toBe(status);
        expect(state.statusReason).toBe('Fondos insuficientes');
        expect(getTimes).toHaveLength(1);
      },
    );

    it.each(['PROVIDER_UNREACHABLE', 'AMOUNT_MISMATCH'])(
      'keeps the statusReason code %s untouched',
      async (reason) => {
        respondWith(withStatus('ERROR', reason));
        const store = newStore();
        const done = run(store, new AbortController().signal);

        await flush();
        await done;

        expect(store.getState().transaction.statusReason).toBe(reason);
      },
    );

    it('stores a null statusReason when the API sends none', async () => {
      respondWith(withStatus('APPROVED'));
      const store = newStore();
      const done = run(store, new AbortController().signal);

      await flush();
      await done;

      expect(store.getState().transaction.statusReason).toBeNull();
    });
  });

  describe('timing', () => {
    it('sends the first GET without waiting and the second after 2000 ms', async () => {
      respondWith(pending, pending);
      const store = newStore();
      const controller = new AbortController();
      const start = Date.now();
      const done = run(store, controller.signal);

      await flush();
      expect(getTimes).toEqual([start]);

      await elapse(POLL_INTERVAL_MS - 1);
      expect(getTimes).toHaveLength(1);

      await elapse(1);
      expect(getTimes).toEqual([start, start + POLL_INTERVAL_MS]);

      controller.abort();
      await done;
    });
  });

  describe('30 pending polls', () => {
    it('ends stuck after exactly 30 GET requests and leaves no timer behind', async () => {
      respondWith(pending);
      const store = newStore();
      const done = run(store, new AbortController().signal);

      await flush();
      await elapse(POLL_INTERVAL_MS * (MAX_POLLS - 1));
      await done;

      expect(getTimes).toHaveLength(MAX_POLLS);
      expect(store.getState().transaction.pollState).toBe('stuck');
      expect(store.getState().transaction.status).toBe('PENDING');
      expect(jest.getTimerCount()).toBe(0);

      await elapse(POLL_INTERVAL_MS * 5);
      expect(getTimes).toHaveLength(MAX_POLLS);
    });

    it('counts the first 29 polls as ticks and only the 30th as settled', async () => {
      respondWith(pending);
      const store = newStore();
      const done = run(store, new AbortController().signal);

      await flush();
      await elapse(POLL_INTERVAL_MS * (MAX_POLLS - 1));
      await done;

      expect(actions.filter((a) => a.type === 'transaction/pollTicked')).toHaveLength(
        MAX_POLLS - 1,
      );
      expect(settledPayloads()).toEqual([{ outcome: 'stuck', detail: detail('PENDING') }]);
    });
  });

  describe('transient failures', () => {
    it.each([
      ['5xx', serverError],
      ['429', tooManyRequests],
      ['network error', networkError],
      ['403', forbiddenOrigin],
      ['404 ROUTE_NOT_FOUND', routeNotFound],
    ] as const)(
      'counts a %s as one poll and keeps going until APPROVED',
      async (_name, failure) => {
        respondWith(failure, failure, withStatus('APPROVED'));
        const store = newStore();
        const done = run(store, new AbortController().signal);

        await flush();
        await elapse(POLL_INTERVAL_MS * 2);
        await done;

        expect(getTimes).toHaveLength(3);
        expect(store.getState().transaction.pollState).toBe('settled');
        expect(store.getState().transaction.status).toBe('APPROVED');
      },
    );

    it.each([
      ['5xx', serverError],
      ['429', tooManyRequests],
      ['network error', networkError],
    ] as const)('stops after 30 failed polls of type %s', async (_name, failure) => {
      respondWith(failure);
      const store = newStore();
      const done = run(store, new AbortController().signal);

      await flush();
      await elapse(POLL_INTERVAL_MS * (MAX_POLLS - 1));
      await done;

      expect(getTimes).toHaveLength(MAX_POLLS);
      expect(store.getState().transaction.pollState).toBe('stuck');
      expect(jest.getTimerCount()).toBe(0);
    });

    it('settles stuck without detail when the 30th poll fails', async () => {
      respondWith(...repeat(pending, MAX_POLLS - 1), serverError);
      const store = newStore();
      const done = run(store, new AbortController().signal);

      await flush();
      await elapse(POLL_INTERVAL_MS * (MAX_POLLS - 1));
      await done;

      expect(getTimes).toHaveLength(MAX_POLLS);
      expect(settledPayloads()).toEqual([{ outcome: 'stuck', detail: undefined }]);
      expect(store.getState().transaction.pollState).toBe('stuck');
    });

    it('does not apply a detail when a poll fails', async () => {
      respondWith(serverError, withStatus('DECLINED'));
      const store = newStore();
      const done = run(store, new AbortController().signal);

      await flush();
      expect(store.getState().transaction.status).toBeNull();
      expect(actions[1]).toEqual({ type: 'transaction/pollTicked', payload: undefined });

      await elapse(POLL_INTERVAL_MS);
      await done;
      expect(store.getState().transaction.status).toBe('DECLINED');
    });
  });

  describe('404 TRANSACTION_NOT_FOUND', () => {
    it('settles as not-found on the first poll with a single GET', async () => {
      respondWith(notFound);
      const store = newStore();
      const done = run(store, new AbortController().signal);

      await flush();
      await done;

      expect(getTimes).toHaveLength(1);
      expect(store.getState().transaction.pollState).toBe('not-found');
      expect(settledPayloads()).toEqual([{ outcome: 'not-found' }]);
      expect(jest.getTimerCount()).toBe(0);

      await elapse(POLL_INTERVAL_MS * 3);
      expect(getTimes).toHaveLength(1);
    });

    it('stops later as well, after some pending polls', async () => {
      respondWith(pending, pending, notFound);
      const store = newStore();
      const done = run(store, new AbortController().signal);

      await flush();
      await elapse(POLL_INTERVAL_MS * 2);
      await done;

      expect(getTimes).toHaveLength(3);
      expect(store.getState().transaction.pollState).toBe('not-found');
    });
  });

  describe('abort', () => {
    it('sends no more GET and leaves no timer when aborted during the delay', async () => {
      respondWith(pending);
      const store = newStore();
      const controller = new AbortController();
      const done = run(store, controller.signal);

      await flush();
      expect(getTimes).toHaveLength(1);
      expect(jest.getTimerCount()).toBe(1);

      controller.abort();
      await done;

      expect(jest.getTimerCount()).toBe(0);
      await elapse(POLL_INTERVAL_MS * 3);
      expect(getTimes).toHaveLength(1);
      expect(store.getState().transaction.pollState).toBe('polling');
      expect(actionTypes()).toEqual(['transaction/pollStarted', 'transaction/pollTicked']);
    });

    it('dispatches nothing when aborted while a GET is in flight', async () => {
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      server.use(
        http.get(GET_URL, async () => {
          getTimes.push(Date.now());
          await gate;
          return HttpResponse.json(detail('APPROVED'));
        }),
      );
      const store = newStore();
      const controller = new AbortController();
      const done = run(store, controller.signal);

      await flush();
      expect(getTimes).toHaveLength(1);

      controller.abort();
      release();
      await done;

      expect(actionTypes()).toEqual(['transaction/pollStarted']);
      expect(store.getState().transaction.status).toBeNull();
      expect(store.getState().transaction.pollState).toBe('polling');
      expect(jest.getTimerCount()).toBe(0);
    });

    it('ignores a late failure after abort as well', async () => {
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      server.use(
        http.get(GET_URL, async () => {
          await gate;
          return HttpResponse.json(
            { statusCode: 404, code: 'TRANSACTION_NOT_FOUND', message: 'x', details: [] },
            { status: 404 },
          );
        }),
      );
      const store = newStore();
      const controller = new AbortController();
      const done = run(store, controller.signal);

      await flush();
      controller.abort();
      release();
      await done;

      expect(store.getState().transaction.pollState).toBe('polling');
    });

    it('does nothing, not even pollStarted, when the signal is already aborted', async () => {
      respondWith(pending);
      const store = newStore();
      const controller = new AbortController();
      controller.abort();

      await expect(run(store, controller.signal)).resolves.toBeUndefined();

      expect(actions).toEqual([]);
      expect(getTimes).toHaveLength(0);
      expect(store.getState().transaction.pollState).toBe('idle');
      expect(jest.getTimerCount()).toBe(0);
    });
  });

  describe('a new cycle with the same id ("Consultar de nuevo")', () => {
    it('starts counting at 0 again', async () => {
      respondWith(pending);
      const store = newStore();

      const first = run(store, new AbortController().signal);
      await flush();
      await elapse(POLL_INTERVAL_MS * (MAX_POLLS - 1));
      await first;
      expect(getTimes).toHaveLength(MAX_POLLS);
      expect(store.getState().transaction.pollState).toBe('stuck');

      const second = run(store, new AbortController().signal);
      await flush();
      expect(store.getState().transaction.pollState).toBe('polling');
      await elapse(POLL_INTERVAL_MS * (MAX_POLLS - 2));
      expect(store.getState().transaction.pollState).toBe('polling');
      expect(getTimes).toHaveLength(MAX_POLLS * 2 - 1);

      await elapse(POLL_INTERVAL_MS);
      await second;

      expect(getTimes).toHaveLength(MAX_POLLS * 2);
      expect(store.getState().transaction.pollState).toBe('stuck');
      expect(jest.getTimerCount()).toBe(0);
    });

    it('can settle as final in the second cycle', async () => {
      respondWith(...repeat(pending, MAX_POLLS), withStatus('APPROVED'));
      const store = newStore();

      const first = run(store, new AbortController().signal);
      await flush();
      await elapse(POLL_INTERVAL_MS * (MAX_POLLS - 1));
      await first;

      const second = run(store, new AbortController().signal);
      await flush();
      await second;

      expect(store.getState().transaction.pollState).toBe('settled');
      expect(store.getState().transaction.status).toBe('APPROVED');
    });
  });

  describe('safety', () => {
    it('resolves, never rejects, for every kind of failure', async () => {
      const cases: Step[] = [
        networkError,
        serverError,
        tooManyRequests,
        notFound,
        () => new HttpResponse('<html>', { status: 200 }),
      ];
      for (const step of cases) {
        respondWith(step);
        const done = run(newStore(), new AbortController().signal);
        const outcome = done.then(
          () => 'resolved',
          () => 'rejected',
        );
        await flush();
        await elapse(POLL_INTERVAL_MS * MAX_POLLS);
        await expect(outcome).resolves.toBe('resolved');
        server.resetHandlers();
      }
    });

    it('never sends POST /transactions', async () => {
      respondWith(serverError, pending, notFound);
      const done = run(newStore(), new AbortController().signal);

      await flush();
      await elapse(POLL_INTERVAL_MS * 3);
      await done;

      expect(getTimes).toHaveLength(3);
      expect(postCalls).toBe(0);
    });

    it('encodes the transaction id in the URL', async () => {
      let requested = '';
      server.use(
        http.get(GET_URL, ({ request }) => {
          requested = new URL(request.url).pathname;
          return HttpResponse.json(detail('APPROVED'));
        }),
      );
      const done = run(newStore(), new AbortController().signal, {}, 'a/b');

      await flush();
      await done;

      expect(requested).toBe('/api/v1/transactions/a%2Fb');
    });
  });

  describe('injected delay', () => {
    it('uses options.delay with POLL_INTERVAL_MS and the signal, and sends no timers', async () => {
      respondWith(pending, pending, withStatus('VOIDED'));
      const delay = jest.fn<Promise<void>, [number, AbortSignal]>(async () => undefined);
      const controller = new AbortController();

      await run(newStore(), controller.signal, { delay });

      expect(delay).toHaveBeenCalledTimes(2);
      expect(delay).toHaveBeenNthCalledWith(1, POLL_INTERVAL_MS, controller.signal);
      expect(getTimes).toHaveLength(3);
      expect(jest.getTimerCount()).toBe(0);
    });
  });
});

describe('abortableDelay', () => {
  it('resolves after the given time and clears its own listener', async () => {
    const controller = new AbortController();
    let resolved = false;
    const waiting = abortableDelay(500, controller.signal).then(() => {
      resolved = true;
    });

    await elapse(499);
    expect(resolved).toBe(false);
    await elapse(1);
    await waiting;

    expect(resolved).toBe(true);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('resolves at once and clears the timer when the signal aborts', async () => {
    const controller = new AbortController();
    const waiting = abortableDelay(POLL_INTERVAL_MS, controller.signal);
    expect(jest.getTimerCount()).toBe(1);

    controller.abort();
    await waiting;

    expect(jest.getTimerCount()).toBe(0);
  });

  it('resolves at once, without a timer, when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();

    await abortableDelay(POLL_INTERVAL_MS, controller.signal);

    expect(jest.getTimerCount()).toBe(0);
  });
});
