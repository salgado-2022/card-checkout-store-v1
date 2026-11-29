import { combineReducers, configureStore, type Middleware } from '@reduxjs/toolkit';
import { checkoutReducer } from '../features/checkout/checkout-slice';
import { productReducer } from '../features/product/product-slice';
import { transactionReducer } from '../features/transaction/transaction-slice';
import { appReducer } from './app-slice';
import type { AppConfig } from './config';
import {
  createPersistenceMiddleware,
  getBrowserStorage,
} from './persistence/persistence-middleware';
import type { PersistableState } from './persistence/snapshot';

const rootReducer = combineReducers({
  app: appReducer,
  product: productReducer,
  checkout: checkoutReducer,
  transaction: transactionReducer,
});

export type RootState = ReturnType<typeof rootReducer>;

// What thunks receive as `extra`. It is undefined only in tests that build a store without a config.
export type ThunkExtraArgument = AppConfig | undefined;

// A factory keeps each test on its own store. `main.tsx` builds the app store from the restored
// snapshot and the validated config, so the first render already shows the resumed step.
// `extraMiddleware` runs after the persistence middleware. Tests use it to record dispatched actions.
export function createAppStore(
  preloadedState?: Partial<PersistableState>,
  config?: AppConfig,
  extraMiddleware: readonly Middleware[] = [],
) {
  return configureStore({
    reducer: rootReducer,
    preloadedState,
    // Redux DevTools only in development: production never exposes the state to an extension.
    devTools: import.meta.env.DEV === true,
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({ thunk: { extraArgument: config as ThunkExtraArgument } })
        .concat(createPersistenceMiddleware(getBrowserStorage()))
        .concat(extraMiddleware),
  });
}

export type AppStore = ReturnType<typeof createAppStore>;
export type AppDispatch = AppStore['dispatch'];
