import { clearCheckout } from '../../app/session-actions';
import type { Product } from '../../shared/api/types';
import {
  initialProductState,
  productReducer,
  productsFailed,
  productsLoaded,
  productsLoading,
  selectProduct,
  setQuantity,
} from './product-slice';

function product(id: string, stock: number): Product {
  return {
    id,
    sku: `sku-${id}`,
    name: `Product ${id}`,
    description: 'Fake product',
    imageUrl: `/images/${id}.webp`,
    priceInCents: 12_000_000,
    currency: 'COP',
    stock,
  };
}

const loaded = productReducer(
  initialProductState,
  productsLoaded([product('a', 9), product('b', 3), product('c', 0)]),
);

describe('product slice', () => {
  it('starts idle with nothing selected', () => {
    expect(initialProductState).toEqual({
      items: [],
      status: 'idle',
      error: null,
      selectedProductId: null,
      quantity: 1,
    });
  });

  it('marks the list as loading and clears a previous error', () => {
    const failed = productReducer(initialProductState, productsFailed({ kind: 'network' }));
    const state = productReducer(failed, productsLoading());
    expect(state.status).toBe('loading');
    expect(state.error).toBeNull();
  });

  it('stores the failure', () => {
    const state = productReducer(initialProductState, productsFailed({ kind: 'network' }));
    expect(state.status).toBe('error');
    expect(state.error).toEqual({ kind: 'network' });
  });

  it('stores the loaded items and marks the list ready', () => {
    expect(loaded.status).toBe('ready');
    expect(loaded.items).toHaveLength(3);
    expect(loaded.error).toBeNull();
  });

  it('keeps the quantity when the selected product still has enough stock after a reload', () => {
    let state = productReducer(loaded, selectProduct('a'));
    state = productReducer(state, setQuantity(4));
    state = productReducer(state, productsLoaded([product('a', 9)]));
    expect(state.quantity).toBe(4);
  });

  it('clamps the quantity to the new stock when the selected product loses stock', () => {
    let state = productReducer(loaded, selectProduct('a'));
    state = productReducer(state, setQuantity(5));
    state = productReducer(state, productsLoaded([product('a', 2)]));
    expect(state.quantity).toBe(2);
  });

  it('keeps the quantity when the selected product is missing from the new list', () => {
    let state = productReducer(loaded, selectProduct('a'));
    state = productReducer(state, setQuantity(3));
    state = productReducer(state, productsLoaded([product('b', 3)]));
    expect(state.selectedProductId).toBe('a');
    expect(state.quantity).toBe(3);
  });

  it('selects a product and resets the quantity to 1', () => {
    let state = productReducer(loaded, selectProduct('a'));
    state = productReducer(state, setQuantity(4));
    state = productReducer(state, selectProduct('b'));
    expect(state.selectedProductId).toBe('b');
    expect(state.quantity).toBe(1);
  });

  it('clears the selection with null', () => {
    const state = productReducer(productReducer(loaded, selectProduct('a')), selectProduct(null));
    expect(state.selectedProductId).toBeNull();
    expect(state.quantity).toBe(1);
  });

  it.each([
    ['a', 9, 7, 5],
    ['a', 9, 0, 1],
    ['b', 3, 5, 3],
    ['b', 3, 2, 2],
    ['c', 0, 4, 1],
  ])(
    'clamps setQuantity on product %s (stock %i) from %i to %i',
    (id, _stock, requested, expected) => {
      const state = productReducer(
        productReducer(loaded, selectProduct(id)),
        setQuantity(requested),
      );
      expect(state.quantity).toBe(expected);
    },
  );

  it('ignores setQuantity when nothing is selected', () => {
    expect(productReducer(loaded, setQuantity(4))).toBe(loaded);
  });

  it('ignores setQuantity when the selected product is not in the list', () => {
    const state = productReducer(loaded, selectProduct('missing'));
    expect(productReducer(state, setQuantity(4))).toBe(state);
  });

  it('clearCheckout drops the selection and the quantity but keeps the loaded items', () => {
    let state = productReducer(loaded, selectProduct('a'));
    state = productReducer(state, setQuantity(4));
    state = productReducer(state, clearCheckout());
    expect(state.selectedProductId).toBeNull();
    expect(state.quantity).toBe(1);
    expect(state.items).toEqual(loaded.items);
    expect(state.status).toBe('ready');
  });
});
