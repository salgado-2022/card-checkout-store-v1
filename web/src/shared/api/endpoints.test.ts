/**
 * @jest-environment node
 */
// msw v2 needs the Fetch API globals, which the node test environment provides.
import { err, ok } from 'neverthrow';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { endpoints } from './endpoints';
import type { CreateTransactionBody, CustomerDraft } from './types';

type ViteEnvGlobal = { __VITE_ENV__?: Record<string, string> };

const API_BASE = 'https://api.test/api/v1';
const IDEMPOTENCY_KEY = 'key-endpoints-1';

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

const customer: CustomerDraft = {
  fullName: 'Ana Pérez',
  email: 'ana@example.com',
  phone: '3001234567',
  documentType: 'CC',
  documentNumber: '1234567890',
};

const transactionBody: CreateTransactionBody = {
  productId: '01HZX0000000000000000000PR',
  quantity: 2,
  customerId: '01HZX0000000000000000000CU',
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

describe('endpoints', () => {
  it('getProducts returns the parsed product list from GET /products', async () => {
    const products = [
      {
        id: '01HZX0000000000000000000PR',
        sku: 'SKU-0001',
        name: 'Auriculares',
        description: 'Inalámbricos',
        imageUrl: '/images/auriculares.webp',
        priceInCents: 12000000,
        currency: 'COP',
        stock: 5,
      },
    ];
    server.use(http.get(`${API_BASE}/products`, () => HttpResponse.json(products)));

    await expect(endpoints.getProducts()).resolves.toEqual(ok(products));
  });

  it('getFees returns the fee values from GET /fees', async () => {
    const fees = { currency: 'COP', baseFeeInCents: 300000, deliveryFeeInCents: 800000 };
    server.use(http.get(`${API_BASE}/fees`, () => HttpResponse.json(fees)));

    await expect(endpoints.getFees()).resolves.toEqual(ok(fees));
  });

  it('getAcceptanceTokens returns both tokens from GET /acceptance-tokens', async () => {
    const tokens = {
      acceptanceToken: { token: 'acc_test_fake', permalink: 'https://payment.test/acc' },
      acceptPersonalAuth: { token: 'auth_test_fake', permalink: 'https://payment.test/auth' },
    };
    server.use(http.get(`${API_BASE}/acceptance-tokens`, () => HttpResponse.json(tokens)));

    await expect(endpoints.getAcceptanceTokens()).resolves.toEqual(ok(tokens));
  });

  it('upsertCustomer sends the draft as a JSON POST to /customers', async () => {
    let received: unknown;
    server.use(
      http.post(`${API_BASE}/customers`, async ({ request }) => {
        received = await request.json();
        return HttpResponse.json(
          { id: '01HZX0000000000000000000CU', ...customer, createdAt: 'x', updatedAt: 'x' },
          { status: 201 },
        );
      }),
    );

    const result = await endpoints.upsertCustomer(customer);

    expect(received).toEqual(customer);
    expect(result.isOk()).toBe(true);
  });

  it('createTransaction sends the body and the Idempotency-Key header to POST /transactions', async () => {
    let idempotencyKey: string | null = null;
    let received: unknown;
    server.use(
      http.post(`${API_BASE}/transactions`, async ({ request }) => {
        idempotencyKey = request.headers.get('idempotency-key');
        received = await request.json();
        return HttpResponse.json(
          { id: '01HZX0000000000000000000EF', status: 'PENDING' },
          {
            status: 201,
          },
        );
      }),
    );

    const result = await endpoints.createTransaction(transactionBody, IDEMPOTENCY_KEY);

    expect(idempotencyKey).toBe(IDEMPOTENCY_KEY);
    expect(received).toEqual(transactionBody);
    expect(result.isOk()).toBe(true);
  });

  it('createTransaction sends no amount property in the body', async () => {
    let received: Record<string, unknown> = {};
    server.use(
      http.post(`${API_BASE}/transactions`, async ({ request }) => {
        received = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({}, { status: 201 });
      }),
    );

    await endpoints.createTransaction(transactionBody, IDEMPOTENCY_KEY);

    expect(Object.keys(received)).not.toEqual(
      expect.arrayContaining(['amountInCents', 'totalInCents']),
    );
  });

  it('createTransaction returns the envelope as an Err when the API answers 409', async () => {
    const envelope = {
      statusCode: 409,
      code: 'INSUFFICIENT_STOCK',
      message: 'Not enough stock.',
      details: ['quantity: available=1'],
    };
    server.use(
      http.post(`${API_BASE}/transactions`, () => HttpResponse.json(envelope, { status: 409 })),
    );

    const result = await endpoints.createTransaction(transactionBody, IDEMPOTENCY_KEY);

    expect(result).toEqual(err({ kind: 'http', status: 409, body: envelope }));
  });

  it('getTransaction reads GET /transactions/:id with the id encoded in the path', async () => {
    let requestedPath = '';
    server.use(
      http.get(`${API_BASE}/transactions/:id`, ({ request }) => {
        requestedPath = new URL(request.url).pathname;
        return HttpResponse.json({ id: 'tx 1', status: 'APPROVED' });
      }),
    );

    const result = await endpoints.getTransaction('tx 1');

    expect(requestedPath).toBe('/api/v1/transactions/tx%201');
    expect(result.isOk()).toBe(true);
  });
});
