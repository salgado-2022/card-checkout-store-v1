/**
 * @jest-environment ./jest/jsdom-fetch-environment.ts
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { Provider } from 'react-redux';
import { createAppStore, type AppStore } from '../../../app/store';
import { API_BASE, CATALOG, makeProduct } from '../product-fixtures';
import { ProductScreen } from './ProductScreen';

type ViteEnvGlobal = { __VITE_ENV__?: Record<string, string> };

const PRODUCTS_URL = `${API_BASE}/products`;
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

function renderScreen(store: AppStore = createAppStore()): AppStore {
  render(
    <Provider store={store}>
      <ProductScreen />
    </Provider>,
  );
  return store;
}

function serveCatalog(): void {
  server.use(http.get(PRODUCTS_URL, () => HttpResponse.json(CATALOG)));
}

// A card button is named by the product name, the price and the stock or "Agotado".
function card(name: string): HTMLElement {
  return screen.getByRole('button', { name: new RegExp(name) });
}

describe('ProductScreen', () => {
  it('says so when the catalog is empty', async () => {
    server.use(http.get(PRODUCTS_URL, () => HttpResponse.json([])));
    renderScreen();

    expect(await screen.findByText('No hay productos disponibles.')).toBeVisible();
  });

  it('shows the Spanish title', async () => {
    serveCatalog();
    renderScreen();

    expect(screen.getByRole('heading', { level: 1, name: 'Tienda de productos' })).toBeVisible();
    await screen.findByRole('button', { name: /Producto de prueba prd-a/ });
  });

  it('shows skeletons while GET /products is pending, then the cards', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get(PRODUCTS_URL, async () => {
        await gate;
        return HttpResponse.json(CATALOG);
      }),
    );
    renderScreen();

    expect(screen.getByText('Cargando productos')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Producto de prueba/ })).toBeNull();

    release();
    await screen.findByRole('button', { name: /Producto de prueba prd-a/ });
    expect(screen.queryByText('Cargando productos')).toBeNull();
  });

  it('renders one card per product with the COP price, stock and image attributes', async () => {
    serveCatalog();
    renderScreen();

    const first = await screen.findByRole('button', { name: /Producto de prueba prd-a/ });
    expect(within(first).getByText('$ 120.000')).toBeInTheDocument();
    expect(within(first).getByText('Disponibles: 9')).toBeInTheDocument();
    expect(within(card('prd-b')).getByText('$ 89.500')).toBeInTheDocument();

    const images = screen.getAllByRole('img');
    expect(images).toHaveLength(CATALOG.length);
    images.forEach((image) => {
      expect(image).toHaveAttribute('width', '800');
      expect(image).toHaveAttribute('height', '800');
      expect(image).toHaveAttribute('alt');
    });
    expect(images[0]).toHaveAttribute('loading', 'eager');
    expect(images[1]).toHaveAttribute('loading', 'lazy');
    expect(images[2]).toHaveAttribute('loading', 'lazy');
  });

  it('marks a product with no stock as "Agotado" and does not let it be selected', async () => {
    serveCatalog();
    const store = renderScreen();
    const soldOut = await screen.findByRole('button', { name: /Producto de prueba prd-c/ });

    expect(soldOut).toBeDisabled();
    expect(within(soldOut).getByText('Agotado')).toBeInTheDocument();
    await userEvent.click(soldOut);

    expect(store.getState().product.selectedProductId).toBeNull();
    expect(screen.queryByRole('group', { name: 'Cantidad' })).toBeNull();
  });

  it('shows a Spanish error with "Reintentar" and sends the request again on click', async () => {
    let requests = 0;
    server.use(
      http.get(PRODUCTS_URL, () => {
        requests += 1;
        if (requests === 1) {
          return HttpResponse.json(
            { statusCode: 500, code: 'INTERNAL_ERROR', message: 'Internal error' },
            { status: 500 },
          );
        }
        return HttpResponse.json(CATALOG);
      }),
    );
    renderScreen();

    expect(await screen.findByRole('alert')).toHaveTextContent('Algo salió mal. Intenta de nuevo.');
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    await screen.findByRole('button', { name: /Producto de prueba prd-a/ });
    expect(requests).toBe(2);
  });

  it('shows the connection message for a network failure', async () => {
    server.use(http.get(PRODUCTS_URL, () => HttpResponse.error()));
    renderScreen();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No pudimos conectar con el servidor. Revisa tu conexión.',
    );
  });

  it('opens the detail when a product is chosen, with the unit price and quantity 1', async () => {
    serveCatalog();
    const store = renderScreen();
    await userEvent.click(await screen.findByRole('button', { name: /Producto de prueba prd-a/ }));

    expect(store.getState().product.selectedProductId).toBe('prd-a');
    expect(
      screen.getByRole('heading', { level: 2, name: 'Producto de prueba prd-a' }),
    ).toBeVisible();
    expect(screen.getByText('Descripción de prueba prd-a')).toBeInTheDocument();
    expect(screen.getByText('$ 120.000')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Cantidad' })).getByText('1')).toBeVisible();
  });

  it('keeps the quantity between 1 and min(stock, 5) and disables the limits', async () => {
    serveCatalog();
    renderScreen();
    await userEvent.click(await screen.findByRole('button', { name: /Producto de prueba prd-a/ }));
    const group = screen.getByRole('group', { name: 'Cantidad' });
    const decrease = within(group).getByRole('button', { name: 'Disminuir cantidad' });
    const increase = within(group).getByRole('button', { name: 'Aumentar cantidad' });

    expect(decrease).toBeDisabled();
    expect(increase).toBeEnabled();

    for (let i = 0; i < 4; i += 1) {
      await userEvent.click(increase);
    }
    expect(within(group).getByText('5')).toBeVisible();
    expect(increase).toBeDisabled();

    await userEvent.click(increase);
    expect(within(group).getByText('5')).toBeVisible();

    await userEvent.click(decrease);
    expect(within(group).getByText('4')).toBeVisible();
    expect(decrease).toBeEnabled();
  });

  it('caps the quantity at the stock when the stock is below 5', async () => {
    serveCatalog();
    renderScreen();
    await userEvent.click(await screen.findByRole('button', { name: /Producto de prueba prd-b/ }));
    const group = screen.getByRole('group', { name: 'Cantidad' });
    const increase = within(group).getByRole('button', { name: 'Aumentar cantidad' });

    await userEvent.click(increase);
    await userEvent.click(increase);

    expect(within(group).getByText('3')).toBeVisible();
    expect(increase).toBeDisabled();
  });

  it('"Comprar" stores the selection and moves to step 2, then locks the detail', async () => {
    serveCatalog();
    const store = renderScreen();
    await userEvent.click(await screen.findByRole('button', { name: /Producto de prueba prd-a/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Aumentar cantidad' }));

    await userEvent.click(screen.getByRole('button', { name: 'Comprar' }));

    expect(store.getState().checkout.step).toBe(2);
    expect(store.getState().product.selectedProductId).toBe('prd-a');
    expect(store.getState().product.quantity).toBe(2);
    expect(screen.getByRole('button', { name: 'Comprar' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Volver al catálogo' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Aumentar cantidad' })).toBeDisabled();
  });

  it('"Volver al catálogo" returns to the list of products', async () => {
    serveCatalog();
    const store = renderScreen();
    await userEvent.click(await screen.findByRole('button', { name: /Producto de prueba prd-a/ }));

    await userEvent.click(screen.getByRole('button', { name: 'Volver al catálogo' }));

    expect(store.getState().product.selectedProductId).toBeNull();
    expect(await screen.findByRole('button', { name: /Producto de prueba prd-b/ })).toBeVisible();
  });

  it('requests GET /products again each time the screen is shown', async () => {
    let requests = 0;
    server.use(
      http.get(PRODUCTS_URL, () => {
        requests += 1;
        return HttpResponse.json(requests === 1 ? CATALOG : [makeProduct('prd-a', 2)]);
      }),
    );
    const store = createAppStore();
    const { unmount } = render(
      <Provider store={store}>
        <ProductScreen />
      </Provider>,
    );
    await screen.findByRole('button', { name: /Producto de prueba prd-a/ });
    unmount();

    render(
      <Provider store={store}>
        <ProductScreen />
      </Provider>,
    );

    await waitFor(() => expect(requests).toBe(2));
    expect(await screen.findByText('Disponibles: 2')).toBeInTheDocument();
  });
});
