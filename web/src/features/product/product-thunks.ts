import type { ThunkAction, UnknownAction } from '@reduxjs/toolkit';
import type { RootState, ThunkExtraArgument } from '../../app/store';
import { clearCheckout } from '../../app/session-actions';
import { endpoints } from '../../shared/api/endpoints';
import { productsFailed, productsLoaded, productsLoading } from './product-slice';

// Loads the catalog with GET /products. Failures go to the store as data, so the thunk never throws.
// After a successful load, a checkout restored at step 2 whose product is no longer listed is
// cleared and the shopper starts again at step 1 (Requirement 13.10). Step 4 is not cleared here.
export function fetchProducts(): ThunkAction<
  Promise<void>,
  RootState,
  ThunkExtraArgument,
  UnknownAction
> {
  return (dispatch, getState) => {
    dispatch(productsLoading());
    return endpoints.getProducts().match(
      (items) => {
        dispatch(productsLoaded(items));
        const { checkout, product } = getState();
        const selectedStillListed = items.some((item) => item.id === product.selectedProductId);
        if (checkout.step === 2 && !selectedStillListed) {
          dispatch(clearCheckout());
        }
      },
      (error) => {
        dispatch(productsFailed(error));
      },
    );
  };
}
