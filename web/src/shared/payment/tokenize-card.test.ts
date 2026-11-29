/**
 * @jest-environment node
 */
// msw needs the Fetch API globals, which only the node test environment provides.
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { REQUEST_TIMEOUT_MS } from '../api/request-signal';
import { tokenizeCard, type CardData } from './tokenize-card';

const PAYMENT_API_URL = 'https://pay.test/v1';
const PUBLIC_KEY = 'pub_test_fake';
const TOKEN = 'tok_test_fake';
const CONFIG = { paymentApiUrl: PAYMENT_API_URL, paymentPublicKey: PUBLIC_KEY };

const CARD: CardData = {
  number: '4242424242424242',
  cvc: '123',
  expMonth: '12',
  expYear: '30',
  holder: 'Ana Pérez',
};

const server = setupServer();

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe('tokenizeCard', () => {
  it('returns the token from a 2xx response', async () => {
    server.use(
      http.post(`${PAYMENT_API_URL}/tokens/cards`, () =>
        HttpResponse.json({ status: 'CREATED', data: { id: TOKEN } }, { status: 201 }),
      ),
    );

    const result = await tokenizeCard(CARD, CONFIG);

    expect(result.isOk()).toBe(true);
    expect(result._unsafeUnwrap()).toEqual({ token: TOKEN });
  });

  it('sends the public key as Bearer and the card fields only in the JSON body', async () => {
    let authorization: string | null = null;
    let contentType: string | null = null;
    let requestUrl = '';
    let sentBody: unknown;
    server.use(
      http.post(`${PAYMENT_API_URL}/tokens/cards`, async ({ request }) => {
        authorization = request.headers.get('authorization');
        contentType = request.headers.get('content-type');
        requestUrl = request.url;
        sentBody = await request.json();
        return HttpResponse.json({ data: { id: TOKEN } });
      }),
    );

    await tokenizeCard(CARD, CONFIG);

    expect(authorization).toBe(`Bearer ${PUBLIC_KEY}`);
    expect(contentType).toBe('application/json');
    expect(requestUrl).toBe(`${PAYMENT_API_URL}/tokens/cards`);
    expect(requestUrl).not.toContain(CARD.number);
    expect(requestUrl).not.toContain(CARD.cvc);
    expect(sentBody).toEqual({
      number: CARD.number,
      cvc: CARD.cvc,
      exp_month: CARD.expMonth,
      exp_year: CARD.expYear,
      card_holder: CARD.holder,
    });
  });

  it('maps a 422 response to rejected', async () => {
    server.use(
      http.post(`${PAYMENT_API_URL}/tokens/cards`, () =>
        HttpResponse.json({ error: { type: 'INVALID_DATA' } }, { status: 422 }),
      ),
    );

    const result = await tokenizeCard(CARD, CONFIG);

    expect(result._unsafeUnwrapErr()).toEqual({ kind: 'rejected' });
  });

  it('maps a 500 response to unexpected without exposing the body', async () => {
    server.use(
      http.post(`${PAYMENT_API_URL}/tokens/cards`, () =>
        HttpResponse.text(`internal ${CARD.number}`, { status: 500 }),
      ),
    );

    const result = await tokenizeCard(CARD, CONFIG);

    const error = result._unsafeUnwrapErr();
    expect(error).toEqual({ kind: 'unexpected' });
    expect(JSON.stringify(error)).not.toContain(CARD.number);
  });

  it('maps a network failure to network', async () => {
    server.use(http.post(`${PAYMENT_API_URL}/tokens/cards`, () => HttpResponse.error()));

    const result = await tokenizeCard(CARD, CONFIG);

    expect(result._unsafeUnwrapErr()).toEqual({ kind: 'network' });
  });

  it('maps a 2xx response with a non-JSON body to unexpected', async () => {
    server.use(
      http.post(`${PAYMENT_API_URL}/tokens/cards`, () =>
        HttpResponse.text('<html>oops</html>', { status: 200 }),
      ),
    );

    const result = await tokenizeCard(CARD, CONFIG);

    expect(result._unsafeUnwrapErr()).toEqual({ kind: 'unexpected' });
  });

  it.each([
    ['missing data', { status: 'CREATED' }],
    ['data without id', { data: {} }],
    ['empty id', { data: { id: '' } }],
    ['non-string id', { data: { id: 42 } }],
    ['null body', null],
    ['data is null', { data: null }],
  ])('maps a 2xx body with %s to unexpected', async (_label, body) => {
    server.use(http.post(`${PAYMENT_API_URL}/tokens/cards`, () => HttpResponse.json(body)));

    const result = await tokenizeCard(CARD, CONFIG);

    expect(result._unsafeUnwrapErr()).toEqual({ kind: 'unexpected' });
  });

  describe('timeout and caller cancellation', () => {
    // Stands in for AbortSignal.timeout: the signal aborts after `ms` with a TimeoutError reason.
    const abortAfter = (ms: number, name: string): AbortSignal => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(new DOMException('The operation timed out.', name)), ms);
      return controller.signal;
    };

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('uses a 15 second timeout signal on the tokenization request', async () => {
      const timeoutSpy = jest
        .spyOn(AbortSignal, 'timeout')
        .mockImplementation(() => abortAfter(10, 'TimeoutError'));
      server.use(
        http.post(`${PAYMENT_API_URL}/tokens/cards`, () =>
          HttpResponse.json({ data: { id: TOKEN } }),
        ),
      );

      await tokenizeCard(CARD, CONFIG);

      expect(timeoutSpy).toHaveBeenCalledWith(REQUEST_TIMEOUT_MS);
    });

    it('maps a request that outlives the timeout to network', async () => {
      jest.spyOn(AbortSignal, 'timeout').mockImplementation(() => abortAfter(10, 'TimeoutError'));
      server.use(http.post(`${PAYMENT_API_URL}/tokens/cards`, () => new Promise(() => undefined)));

      const result = await tokenizeCard(CARD, CONFIG);

      expect(result._unsafeUnwrapErr()).toEqual({ kind: 'network' });
    });

    it('maps a caller abort to network', async () => {
      const caller = new AbortController();
      server.use(http.post(`${PAYMENT_API_URL}/tokens/cards`, () => new Promise(() => undefined)));
      setTimeout(() => caller.abort(), 10);

      const result = await tokenizeCard(CARD, CONFIG, caller.signal);

      expect(result._unsafeUnwrapErr()).toEqual({ kind: 'network' });
    });

    it('maps a timeout while the response body is read to network', async () => {
      jest.spyOn(AbortSignal, 'timeout').mockImplementation(() => abortAfter(50, 'TimeoutError'));
      // The response headers arrive, but the body never completes. Reading it rejects on abort.
      jest.spyOn(globalThis, 'fetch').mockImplementation((_url, init) =>
        Promise.resolve({
          ok: true,
          status: 201,
          json: () =>
            new Promise((_resolve, reject) => {
              init?.signal?.addEventListener(
                'abort',
                () => reject(new DOMException('aborted', 'AbortError')),
                { once: true },
              );
            }),
        } as unknown as Response),
      );

      const result = await tokenizeCard(CARD, CONFIG);

      expect(result._unsafeUnwrapErr()).toEqual({ kind: 'network' });
    });
  });

  it('sends the request only to the configured payment host', async () => {
    const hosts: string[] = [];
    server.use(
      http.post(`${PAYMENT_API_URL}/tokens/cards`, ({ request }) => {
        hosts.push(new URL(request.url).host);
        return HttpResponse.json({ data: { id: TOKEN } });
      }),
    );

    await tokenizeCard(CARD, CONFIG);

    expect(hosts).toEqual(['pay.test']);
  });
});
