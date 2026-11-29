import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { ApiError } from '../../shared/api/client';
import type { Product } from '../../shared/api/types';
import { clampQuantity } from '../checkout/validators/quantity-clamp';
import { clearCheckout } from '../../app/session-actions';

export interface ProductState {
  readonly items: Product[];
  readonly status: 'idle' | 'loading' | 'ready' | 'error';
  readonly error: ApiError | null;
  readonly selectedProductId: string | null;
  readonly quantity: number;
}

export const initialProductState: ProductState = {
  items: [],
  status: 'idle',
  error: null,
  selectedProductId: null,
  quantity: 1,
};

function findSelected(state: ProductState): Product | undefined {
  return state.items.find((product) => product.id === state.selectedProductId);
}

// This slice is the only owner of the selected product id and the quantity.
export const productSlice = createSlice({
  name: 'product',
  initialState: initialProductState,
  reducers: {
    productsLoading(state) {
      state.status = 'loading';
      state.error = null;
    },
    productsFailed(state, action: PayloadAction<ApiError>) {
      state.status = 'error';
      state.error = action.payload;
    },
    productsLoaded(state, action: PayloadAction<Product[]>) {
      state.items = action.payload;
      state.status = 'ready';
      state.error = null;
      const selected = findSelected(state);
      if (selected) {
        state.quantity = clampQuantity(state.quantity, selected.stock);
      }
    },
    selectProduct(state, action: PayloadAction<string | null>) {
      state.selectedProductId = action.payload;
      state.quantity = 1;
    },
    setQuantity(state, action: PayloadAction<number>) {
      const selected = findSelected(state);
      if (selected) {
        state.quantity = clampQuantity(action.payload, selected.stock);
      }
    },
  },
  extraReducers: (builder) => {
    builder.addCase(clearCheckout, (state) => {
      state.selectedProductId = null;
      state.quantity = 1;
    });
  },
});

export const { productsLoading, productsFailed, productsLoaded, selectProduct, setQuantity } =
  productSlice.actions;
export const productReducer = productSlice.reducer;
