/**
 * @jest-environment ./jest/jsdom-fetch-environment.ts
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { Provider } from 'react-redux';
import { createAppStore, type AppStore } from '../../../app/store';
import { productsLoaded, selectProduct, setQuantity } from '../../product/product-slice';
import { API_BASE, makeProduct } from '../../product/product-fixtures';
import { payFailed, payStarted } from '../../transaction/transaction-slice';
import { payTransaction, type Wait } from '../../transaction/transaction-thunks';
import { submitSucceeded, updateDeliveryField } from '../checkout-slice';
import { restartAfterProviderError } from '../../../app/session-actions';
import { SummaryScreen } from './SummaryScreen';
type ViteEnvGlobal = { __VITE_ENV__?: Record<string, string> };
const TERMS_URL = 'https://legal.test/terms';
const PRIVACY_URL = 'https://legal.test/privacy';
const CREATE_URL = `${API_BASE}/transactions`;
const AMOUNT_WORDS = /amount|total|fee|price|subtotal|cents/i;
const CARD_NUMBER = '4242424242424242';
const CARD_CVC = '918';
// Builds a store on step 3 with a two-unit order of a 120.000 pesos product: subtotal 240.000,
// base fee 3.000, delivery fee 8.000, total 251.000 pesos.
function seededStore(name = 'Producto de prueba prd-a'): AppStore {
  const store = createAppStore();
  store.dispatch(productsLoaded([{ ...makeProduct('prd-a', 9), name }]));
  store.dispatch(selectProduct('prd-a'));
  store.dispatch(setQuantity(2));
  store.dispatch(updateDeliveryField({ field: 'recipientName', value: 'Ana Pérez' }));
  store.dispatch(updateDeliveryField({ field: 'phone', value: '3001234567' }));
  store.dispatch(updateDeliveryField({ field: 'addressLine1', value: 'Calle 1 # 2-3' }));
  store.dispatch(updateDeliveryField({ field: 'city', value: 'Bogotá' }));
  store.dispatch(updateDeliveryField({ field: 'department', value: 'Bogotá D.C.' }));
  store.dispatch(
    submitSucceeded({
      cardToken: 'tok_test_fake',
      acceptanceTokens: {
        acceptanceToken: { token: 'acc_test_fake', permalink: TERMS_URL },
        acceptPersonalAuth: { token: 'auth_test_fake', permalink: PRIVACY_URL },
      },
      fees: { currency: 'COP', baseFeeInCents: 300000, deliveryFeeInCents: 800000 },
      customerId: 'cus_test_fake',
      cardSummary: { brand: 'VISA', lastFour: '4242' },
      installments: 1,
    }),
  );
  return store;
}

function renderSummary(store: AppStore, onPay: () => void = jest.fn()) {
  const view = render(
    <Provider store={store}>
      <SummaryScreen onPay={onPay} />
    </Provider>,
  );
  return { ...view, onPay };
}

const PAY_BUTTON = /^Pagar \$ 251\.000$/;

async function checkBoth(): Promise<void> {
  await userEvent.click(screen.getByRole('checkbox', { name: /términos y condiciones/ }));
  await userEvent.click(screen.getByRole('checkbox', { name: /datos personales/ }));
}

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

type Respond = (call: number) => Response | Promise<Response>;

const server = setupServer();
let bodies: unknown[] = [];
let keys: (string | null)[] = [];
let randomCalls = 0;

// Answers every POST /transactions with `respond`, recording each body and Idempotency-Key.
function handleCreate(respond: Respond): void {
  server.use(
    http.post(CREATE_URL, async ({ request }) => {
      bodies.push(await request.json());
      keys.push(request.headers.get('Idempotency-Key'));
      return respond(keys.length);
    }),
  );
}

const created: Respond = () => HttpResponse.json(transactionResponse, { status: 201 });

function deferred(): { promise: Promise<void>; release: () => void } {
  let release: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

// Renders the summary wired like App does, with the real payTransaction thunk and an injected wait.
function renderWired(store: AppStore, wait: Wait) {
  return renderSummary(store, () => {
    void store.dispatch(payTransaction({ wait }));
  });
}

beforeAll(() => {
  (globalThis as ViteEnvGlobal).__VITE_ENV__ = { VITE_API_BASE: API_BASE };
  server.listen({ onUnhandledRequest: 'error' });
});

beforeEach(() => {
  bodies = [];
  keys = [];
  randomCalls = 0;
  jest.spyOn(crypto, 'randomUUID').mockImplementation(() => {
    randomCalls += 1;
    return `idem-test-${randomCalls}` as unknown as ReturnType<typeof crypto.randomUUID>;
  });
});

afterEach(() => {
  server.resetHandlers();
  jest.restoreAllMocks();
});

afterAll(() => {
  server.close();
  (globalThis as ViteEnvGlobal).__VITE_ENV__ = undefined;
});

describe('SummaryScreen', () => {
  it('shows the product, the amounts, the masked card, the installments and the address', () => {
    renderSummary(seededStore());
    expect(screen.getByRole('heading', { level: 1, name: 'Resumen del pedido' })).toHaveFocus();
    expect(screen.getByText('Producto de prueba prd-a × 2')).toBeVisible();
    expect(screen.getByText('$ 240.000')).toBeVisible();
    expect(screen.getByText('$ 3.000')).toBeVisible();
    expect(screen.getByText('$ 8.000')).toBeVisible();
    expect(screen.getByText('VISA •••• 4242')).toBeVisible();
    expect(screen.getByText('1 cuota')).toBeVisible();
    expect(screen.getByText('Calle 1 # 2-3')).toBeVisible();
    expect(screen.getByText('Bogotá, Bogotá D.C.')).toBeVisible();
    expect(screen.getByRole('button', { name: PAY_BUTTON })).toBeVisible();
  });

  it('renders product text as plain text, never as HTML', () => {
    renderSummary(seededStore('<img src="x" alt="intruso">Neo'));
    expect(screen.getByText('<img src="x" alt="intruso">Neo × 2')).toBeVisible();
    expect(document.querySelector('img[alt="intruso"]')).toBeNull();
  });

  it('returns to step 2 when the shopper activates "Editar"', async () => {
    const store = seededStore();
    renderSummary(store);
    await userEvent.click(screen.getByRole('button', { name: 'Editar' }));
    expect(store.getState().checkout.step).toBe(2);
    expect(store.getState().checkout.cardToken).toBeNull();
  });

  it('keeps the pay button disabled until both unchecked boxes are checked', async () => {
    const { onPay } = renderSummary(seededStore());
    const pay = screen.getByRole('button', { name: PAY_BUTTON });
    expect(screen.getByRole('checkbox', { name: /términos y condiciones/ })).not.toBeChecked();
    expect(pay).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox', { name: /términos y condiciones/ }));
    expect(pay).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox', { name: /datos personales/ }));
    expect(pay).toBeEnabled();
    await userEvent.click(pay);
    expect(onPay).toHaveBeenCalledTimes(1);
  });

  it('links each checkbox to its permalink in a new tab without opener access', () => {
    renderSummary(seededStore());
    const terms = screen.getByRole('link', { name: 'términos y condiciones' });
    const privacy = screen.getByRole('link', { name: 'datos personales' });
    expect(terms).toHaveAttribute('href', TERMS_URL);
    expect(privacy).toHaveAttribute('href', PRIVACY_URL);
    for (const link of [terms, privacy]) {
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }
  });

  it('renders a permalink as a link only when it is an https URL', () => {
    const store = seededStore();
    store.dispatch(
      submitSucceeded({
        cardToken: 'tok_test_fake',
        acceptanceTokens: {
          acceptanceToken: { token: 'acc_test_fake', permalink: 'javascript:alert(1)' },
          acceptPersonalAuth: { token: 'auth_test_fake', permalink: 'http://legal.test/privacy' },
        },
        fees: { currency: 'COP', baseFeeInCents: 300000, deliveryFeeInCents: 800000 },
        customerId: 'cus_test_fake',
        cardSummary: { brand: 'VISA', lastFour: '4242' },
        installments: 1,
      }),
    );
    renderSummary(store);
    expect(screen.queryByRole('link', { name: 'términos y condiciones' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'datos personales' })).toBeNull();
    expect(screen.getByText('términos y condiciones')).not.toHaveAttribute('href');
  });

  it('disables the pay button with a busy state while the payment is pending', () => {
    const store = seededStore();
    renderSummary(store);
    act(() => {
      store.dispatch(payStarted());
    });
    const pay = screen.getByRole('button', { name: PAY_BUTTON });
    expect(pay).toBeDisabled();
    expect(pay).toHaveAttribute('aria-busy', 'true');
  });

  it('disables "Editar" while the payment is pending so no second key can be created', async () => {
    const store = seededStore();
    renderSummary(store);
    expect(screen.getByRole('button', { name: 'Editar' })).toBeEnabled();
    act(() => {
      store.dispatch(payStarted());
    });
    const edit = screen.getByRole('button', { name: 'Editar' });
    expect(edit).toBeDisabled();
    await userEvent.click(edit);
    expect(store.getState().checkout.step).toBe(3);
    act(() => {
      store.dispatch(payFailed('provider-error'));
    });
    expect(screen.getByRole('button', { name: 'Editar' })).toBeEnabled();
  });

  it('shows the stock message with the available units and goes back to the catalog', async () => {
    const store = seededStore();
    renderSummary(store);
    await checkBoth();
    act(() => {
      store.dispatch(
        payFailed({
          kind: 'http',
          status: 409,
          body: { code: 'INSUFFICIENT_STOCK', details: ['quantity: available=1'] },
        }),
      );
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'No hay unidades suficientes de este producto.',
    );
    expect(screen.getByText('Unidades disponibles: 1')).toBeVisible();
    expect(screen.queryByRole('button', { name: PAY_BUTTON })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Volver al catálogo' }));
    expect(store.getState().checkout.step).toBe(1);
  });

  it('shows the stock message without a number when the failure has no available value', () => {
    const store = seededStore();
    renderSummary(store);
    act(() => {
      store.dispatch(payFailed('insufficient-stock'));
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'No hay unidades suficientes de este producto.',
    );
    expect(screen.queryByText(/Unidades disponibles/)).toBeNull();
  });

  it('shows the provider error and "Intentar de nuevo" restarts from step 2 keeping the order', async () => {
    const store = seededStore();
    renderSummary(store);
    act(() => {
      store.dispatch(payFailed('provider-error'));
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'No pudimos procesar tu pago. Intenta de nuevo.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Intentar de nuevo' }));
    const state = store.getState();
    expect(state.checkout.step).toBe(2);
    expect(state.checkout.cardToken).toBeNull();
    expect(state.checkout.acceptanceTokens).toBeNull();
    expect(state.checkout.fees).toBeNull();
    expect(state.product.selectedProductId).toBe('prd-a');
    expect(state.product.quantity).toBe(2);
    expect(state.checkout.delivery.addressLine1).toBe('Calle 1 # 2-3');
    expect(state.transaction.attempt).toBeNull();
  });

  it('shows a generic message for a network failure and keeps the pay button enabled', async () => {
    const store = seededStore();
    const { onPay } = renderSummary(store);
    await checkBoth();
    act(() => {
      store.dispatch(payFailed({ kind: 'network' }));
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'No pudimos conectar con el servidor. Revisa tu conexión',
    );
    const pay = screen.getByRole('button', { name: PAY_BUTTON });
    expect(pay).toBeEnabled();
    await userEvent.click(pay);
    expect(onPay).toHaveBeenCalledTimes(1);
  });

  it('renders nothing when the order data is missing', () => {
    const store = createAppStore();
    const { container } = renderSummary(store);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing once a restart has cleared the acceptance tokens', () => {
    const store = seededStore();
    const { container } = renderSummary(store);
    act(() => {
      store.dispatch(restartAfterProviderError());
    });
    expect(container).toBeEmptyDOMElement();
  });

  it('shows a spinner inside the pay button while the create request is pending', async () => {
    const gate = deferred();
    handleCreate(async (call) => {
      await gate.promise;
      return created(call);
    });
    const store = seededStore();
    renderWired(store, async () => undefined);
    await checkBoth();
    await userEvent.click(screen.getByRole('button', { name: PAY_BUTTON }));

    const pay = screen.getByRole('button', { name: PAY_BUTTON });
    expect(pay).toBeDisabled();
    expect(pay).toHaveAttribute('aria-busy', 'true');
    expect(pay.querySelector('.spinner')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Editar' })).toBeDisabled();

    await userEvent.click(pay);
    expect(keys).toHaveLength(1);

    gate.release();
    await waitFor(() => expect(store.getState().checkout.step).toBe(4));
    expect(store.getState().transaction.id).toBe('txn-test-1');
  });

  it('sends the order without any amount and without card number or CVC', async () => {
    handleCreate(created);
    const store = seededStore();
    renderWired(store, async () => undefined);
    await checkBoth();
    await userEvent.click(screen.getByRole('button', { name: PAY_BUTTON }));
    await waitFor(() => expect(store.getState().checkout.step).toBe(4));

    expect(bodies).toEqual([
      {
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
      },
    ]);
    const serialized = JSON.stringify(bodies);
    expect(serialized).not.toContain(CARD_NUMBER);
    expect(serialized).not.toContain(CARD_CVC);
    for (const name of collectKeys(bodies)) {
      expect(name).not.toMatch(AMOUNT_WORDS);
    }
  });

  it('shows the insufficient stock message from the API with the available units', async () => {
    handleCreate(() =>
      HttpResponse.json(
        {
          statusCode: 409,
          code: 'INSUFFICIENT_STOCK',
          message: 'Insufficient stock',
          details: ['quantity: available=1'],
        },
        { status: 409 },
      ),
    );
    const store = seededStore();
    renderWired(store, async () => undefined);
    await checkBoth();
    await userEvent.click(screen.getByRole('button', { name: PAY_BUTTON }));

    expect(await screen.findByText('Unidades disponibles: 1')).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'No hay unidades suficientes de este producto.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Volver al catálogo' }));
    expect(store.getState().checkout.step).toBe(1);
  });

  it('pressing "Pagar" again after a network failure reuses the same key and body', async () => {
    handleCreate(() => HttpResponse.error());
    const store = seededStore();
    const wait = jest.fn(async () => undefined);
    renderWired(store, wait);
    await checkBoth();
    const pay = screen.getByRole('button', { name: PAY_BUTTON });

    await userEvent.click(pay);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No pudimos conectar con el servidor. Revisa tu conexión',
    );
    expect(pay).toBeEnabled();
    expect(keys).toHaveLength(4);

    await userEvent.click(pay);
    await waitFor(() => expect(keys).toHaveLength(8));
    await waitFor(() => expect(pay).toBeEnabled());

    expect(new Set(keys)).toEqual(new Set(['idem-test-1']));
    expect(randomCalls).toBe(1);
    expect(wait).toHaveBeenCalledTimes(6);
    expect(new Set(bodies.map((body) => JSON.stringify(body))).size).toBe(1);
    expect(store.getState().transaction.attempt?.key).toBe('idem-test-1');
    expect(store.getState().checkout.step).toBe(3);
  });

  it('applies the reduced-motion rule to the sheet and the spinner', () => {
    const { container } = renderSummary(seededStore());
    expect(container.querySelector('.sheet')).not.toBeNull();
    expect(container.querySelector('.backdrop')).not.toBeNull();

    // jsdom does not evaluate media queries, so the rule is checked in the stylesheet source.
    const css = readFileSync(join(__dirname, 'SummaryScreen.module.css'), 'utf8');
    const block = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(css)?.[1];
    expect(block).toBeDefined();
    expect(block).toMatch(/\.sheet[\s\S]*animation: none/);
    expect(block).toMatch(/\.spinner[\s\S]*animation: none/);
  });
});

function collectKeys(value: unknown, found: string[] = []): string[] {
  if (value !== null && typeof value === 'object') {
    for (const [name, inner] of Object.entries(value)) {
      found.push(name);
      collectKeys(inner, found);
    }
  }
  return found;
}
