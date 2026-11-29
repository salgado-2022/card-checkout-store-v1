/**
 * @jest-environment ./jest/jsdom-fetch-environment.ts
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { Provider } from 'react-redux';
import { setStep, submitSucceeded, type CheckoutStep } from '../features/checkout/checkout-slice';
import { productsLoaded, selectProduct } from '../features/product/product-slice';
import { API_BASE, CATALOG } from '../features/product/product-fixtures';
import type { TransactionResponse } from '../shared/api/types';
import { paySucceeded } from './session-actions';
import { createAppStore, type AppStore } from './store';
import { App } from './App';

type ViteEnvGlobal = { __VITE_ENV__?: Record<string, string> };

const PRODUCTS_URL = `${API_BASE}/products`;
const SRC = path.resolve(__dirname, '..');
const server = setupServer();

beforeAll(() => {
  (globalThis as ViteEnvGlobal).__VITE_ENV__ = { VITE_API_BASE: API_BASE };
  server.listen({ onUnhandledRequest: 'error' });
});

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  server.use(http.get(PRODUCTS_URL, () => HttpResponse.json(CATALOG)));
});

afterEach(() => {
  server.resetHandlers();
});

afterAll(() => {
  server.close();
  (globalThis as ViteEnvGlobal).__VITE_ENV__ = undefined;
});

function renderApp(store: AppStore = createAppStore()): AppStore {
  render(
    <Provider store={store}>
      <App />
    </Provider>,
  );
  return store;
}

function goTo(store: AppStore, step: CheckoutStep): void {
  act(() => {
    store.dispatch(setStep(step));
  });
}

// Same seed a completed card submit leaves behind: product, fees and card summary, step 3.
function seedSummary(store: AppStore): void {
  act(() => {
    store.dispatch(productsLoaded([...CATALOG]));
    store.dispatch(selectProduct('prd-a'));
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

const APPROVED: TransactionResponse = {
  id: 'txn-a11y-1',
  reference: 'ORD-A11Y-1',
  status: 'APPROVED',
  amounts: {
    currency: 'COP',
    subtotalInCents: 24_000_000,
    baseFeeInCents: 300_000,
    deliveryFeeInCents: 800_000,
    totalInCents: 25_100_000,
  },
  deliveryId: 'dlv-a11y-1',
  card: { brand: 'VISA', lastFour: '4242' },
  createdAt: '2026-01-01T00:00:00.000Z',
};

// Collects every class token used by the rendered tree, for the width check.
function renderedClassTokens(container: HTMLElement): Set<string> {
  const tokens = new Set<string>();
  for (const element of Array.from(container.querySelectorAll('[class]'))) {
    for (const token of element.getAttribute('class')?.split(/\s+/) ?? []) {
      if (token.length > 0) {
        tokens.add(token);
      }
    }
  }
  return tokens;
}

function moduleCssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      return moduleCssFiles(full);
    }
    return name.endsWith('.module.css') ? [full] : [];
  });
}

// Fixed widths above 320 px declared for any class token, in any CSS Module. Class names are
// unscoped in jsdom (identity-obj-proxy), so a token is checked against every module that declares
// it. That is stricter than checking one file.
function fixedWidthsByClass(): Map<string, string[]> {
  const byClass = new Map<string, string[]>();
  for (const file of moduleCssFiles(SRC)) {
    const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const widths = Array.from(
        match[2].matchAll(/(?:^|;|\s)(width|min-width)\s*:\s*(\d+(?:\.\d+)?)(px|rem)\s*(?=;|$)/g),
      )
        .map(([, property, amount, unit]) => ({
          property,
          px: unit === 'rem' ? Number(amount) * 16 : Number(amount),
        }))
        .filter((entry) => entry.px > 320)
        .map((entry) => `${entry.property}:${entry.px}px`);
      if (widths.length === 0) {
        continue;
      }
      for (const name of Array.from(match[1].matchAll(/\.([A-Za-z][\w-]*)/g), (m) => m[1])) {
        byClass.set(name, [...(byClass.get(name) ?? []), ...widths]);
      }
    }
  }
  return byClass;
}

describe('responsive containers at every step (requirement 15.1)', () => {
  const STEPS: ReadonlyArray<{
    readonly name: string;
    readonly prepare: (store: AppStore) => void;
  }> = [
    { name: 'step 1 product list', prepare: () => undefined },
    { name: 'step 2 card modal', prepare: (store) => goTo(store, 2) },
    { name: 'step 3 summary', prepare: (store) => seedSummary(store) },
    {
      name: 'step 4 status',
      prepare: (store) => {
        act(() => {
          store.dispatch(paySucceeded(APPROVED));
        });
      },
    },
  ];

  it.each(STEPS)(
    '$name renders no container with a fixed width above 320 px',
    async ({ prepare }) => {
      const store = createAppStore();
      const { container, unmount } = render(
        <Provider store={store}>
          <App />
        </Provider>,
      );
      act(() => {
        prepare(store);
      });
      await act(async () => {
        await Promise.resolve();
      });
      const widths = fixedWidthsByClass();
      const offenders = [...renderedClassTokens(container)].filter((token) => widths.has(token));
      expect(offenders.map((token) => `${token}: ${widths.get(token)?.join(', ')}`)).toEqual([]);
      unmount();
    },
  );
});

describe('modal semantics (requirements 5.6, 5.7, 5.8)', () => {
  it('the card modal is a dialog with aria-modal and a name from its heading', async () => {
    const store = renderApp();
    seedSummary(store);
    goTo(store, 2);
    const dialog = await screen.findByRole('dialog', { name: 'Datos de pago y entrega' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
  });

  it('every modal input has a visible label', async () => {
    const store = renderApp();
    seedSummary(store);
    goTo(store, 2);
    await screen.findByRole('dialog');
    for (const name of [
      'Número de tarjeta',
      'Nombre del titular',
      'Vencimiento (MM/AA)',
      'CVC',
      'Cuotas',
      'Nombre completo',
      'Correo electrónico',
      'Celular',
      'Tipo de documento',
      'Número de documento',
      'Dirección',
      'Ciudad',
      'Departamento',
    ]) {
      expect(screen.getByLabelText(name)).toBeInTheDocument();
    }
  });

  it('closing the modal from step 3 returns focus to the main element, not to the body', async () => {
    const user = userEvent.setup();
    const store = renderApp();
    seedSummary(store);
    // Step 3 unmounts the "Editar" control that would have opened the modal, so there is no opener.
    goTo(store, 2);
    await screen.findByRole('dialog');
    await user.click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.querySelector('main')).toHaveFocus();
  });

  it('closing the modal with Escape returns focus to the Comprar button that opened it', async () => {
    const user = userEvent.setup();
    renderApp();
    const card = await screen.findByRole('button', { name: new RegExp(CATALOG[0].name) });
    await user.click(card);
    await user.click(screen.getByRole('button', { name: 'Comprar' }));
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Comprar' })).toHaveFocus();
  });
});

describe('live regions (requirements 11.2, 3.4)', () => {
  it('the status header is a polite live region that announces the result', async () => {
    const store = renderApp();
    act(() => {
      store.dispatch(paySucceeded(APPROVED));
    });
    const status = await screen.findByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent('Pago aprobado');
  });

  it('the countdown text is a polite live region', async () => {
    const store = renderApp();
    act(() => {
      store.dispatch(paySucceeded(APPROVED));
    });
    const countdown = await screen.findByText(/Volverás a la tienda en/);
    expect(countdown).toHaveAttribute('aria-live', 'polite');
  });

  it('the quantity output on the product detail is a polite live region', async () => {
    const user = userEvent.setup();
    renderApp();
    await user.click(await screen.findByRole('button', { name: new RegExp(CATALOG[0].name) }));
    const quantity = screen.getByRole('group', { name: 'Cantidad' }).querySelector('output');
    expect(quantity).toHaveAttribute('aria-live', 'polite');
    expect(quantity).toHaveTextContent('1');
  });
});

describe('focus order on step change (requirement 3.4)', () => {
  it('the summary moves focus to its title, which is its first heading', async () => {
    const store = renderApp();
    seedSummary(store);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Resumen del pedido' }),
    ).toHaveFocus();
  });

  it('the status screen moves focus to its title', async () => {
    const store = renderApp();
    act(() => {
      store.dispatch(paySucceeded(APPROVED));
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Pago aprobado' })).toHaveFocus();
  });
});

describe('images carry alt text (requirement 15.6 and 5.5 companion)', () => {
  it('the summary thumbnail is labelled with the product name', async () => {
    const store = renderApp();
    seedSummary(store);
    const thumb = await screen.findByRole('img', { name: CATALOG[0].name });
    expect(thumb).toHaveAttribute('alt', CATALOG[0].name);
  });

  it('the card brand logo is labelled with the brand name', async () => {
    const store = renderApp();
    seedSummary(store);
    expect(await screen.findByRole('img', { name: 'VISA' })).toBeInTheDocument();
  });
});
