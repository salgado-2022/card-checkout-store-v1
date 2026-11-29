# Design Document

## Overview

This design implements the five-screen card checkout SPA on top of the existing `web/` skeleton (`createAppStore`, `apiRequest`, `getEnv`, the `import.meta.env` Jest transformer, and `bundle.test.ts`). It adds:

- A typed config module that reads the three public `VITE_*` variables once and validates them at startup.
- Redux Toolkit slices for `product`, `checkout` (card + delivery + submit flow) and `transaction` (pay + status polling), each using `createAsyncThunk`-free, neverthrow-based thunks that never throw for business errors.
- A persistence middleware that writes a whitelisted, versioned snapshot to `localStorage` under `checkout:v1` and a bootstrap routine that restores it (or discards it) before the store is used.
- `web/src/shared/api/client.ts` extensions (typed endpoint wrappers) and a new `web/src/shared/payment/tokenize-card.ts` client for the provider's card-tokenization endpoint.
- Pure `Validators` modules (Luhn, brand, expiry, document, money/card formatters) with `fast-check` property tests.
- `web/scripts/generate-images.ts`, a one-time, hand-run script producing committed WebP files with a hard 150 KB budget.
- CSS Modules with a small set of shared design tokens (`:root` custom properties in a global stylesheet imported once) to keep spacing, color and radius consistent across screens without inline styles.
- No changes to CSP enforcement itself (that is CloudFront's job, `.kiro/steering/frontend-ui.md`), but every network call and asset reference is designed to satisfy `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self' <payment API origin>`.

The provider is referred to only as "the payment provider" or "Provider" (per `.kiro/steering/payment-gateway.md`); no company name or documentation link is introduced anywhere in this document or the code it describes.

## Architecture

```
web/src/
  app/
    store.ts                  # extended: root reducer gains product/checkout/transaction,
                               # persistence middleware attached, preloadedState from storage
    app-slice.ts               # kept as-is (ready flag), or folded into checkout bootstrap
    config.ts                  # NEW: AppConfig, loadConfig()
    persistence/
      storage-schema.ts        # NEW: PersistedSnapshotV1 + validator
      persistence-middleware.ts# NEW: Redux middleware, whitelist + write
      restore-snapshot.ts      # NEW: read + validate + expire + step-remap on boot
    App.tsx                     # replaced: renders screen by `step` selector
  features/
    product/
      product-slice.ts         # NEW: products, status, selectedProductId, quantity
      product-thunks.ts         # NEW: fetchProducts()
      components/ProductList.tsx, ProductCard.tsx, ProductDetail.tsx, Skeletons.tsx
    checkout/
      checkout-slice.ts        # NEW: customer, delivery, cardSummary, acceptanceTokens, fees,
                                #      customerId, cardToken, submit status (NO Card_Data)
      checkout-thunks.ts        # NEW: submitCardModal(card, form) orchestrates tokenize + customers + fees + tokens
      validators/
        luhn.ts, card-brand.ts, card-holder.ts, expiry.ts, cvc.ts,
        document-number.ts, contact.ts, address.ts, money-format.ts, card-mask.ts
      components/CardModal.tsx, CardSection.tsx, DeliverySection.tsx, FieldError.tsx
    transaction/
      transaction-slice.ts     # NEW: transaction id, status, amounts, card summary, pollState,
                                #      Payment_Attempt (key + body, memory only)
      transaction-thunks.ts    # NEW: payTransaction() (idempotent create+retry), nextPollOutcome() + startPolling()
      components/SummaryScreen.tsx, StatusScreen.tsx, Countdown.tsx
  shared/
    api/
      client.ts                 # existing apiRequest, unchanged signature
      endpoints.ts               # NEW: typed wrappers (getProducts, getFees, ...)
      error-messages.ts          # NEW: ApiError -> Spanish message
      idempotency-key.ts         # NEW: generateIdempotencyKey()
      env.ts                     # existing
    payment/
      tokenize-card.ts           # NEW: provider tokenization client (fetch, not apiRequest)
    ui/
      Money.tsx, CardBrandLogo.tsx, FocusTrap.tsx, VisuallyHidden.tsx
    styles/
      tokens.css                  # NEW: CSS custom properties (colors, spacing, radius, motion)
  tooling/
    bundle.test.ts               # existing, APP_MARKER updated to Product_Screen text
scripts/
  generate-images.ts             # NEW: sharp-based WebP generator, hand-run
public/
  images/*.webp                  # NEW: committed output of generate-images.ts
```

Dependency direction: `features/*` depend on `shared/*` and `app/*`; `shared/*` never imports from `features/*`. `app/store.ts` wires every feature reducer and the persistence middleware. No file reaches into `api/` — the web app only knows the HTTP contract in `.kiro/steering/api-contract.md`.

## Components and Interfaces

### 1. Config module (`web/src/app/config.ts`)

```typescript
import { err, ok, Result } from 'neverthrow';
import { getEnv, type EnvSource } from '../shared/api/env';

export interface AppConfig {
  readonly apiBase: string;
  readonly paymentApiUrl: string;
  readonly paymentPublicKey: string;
}

export type ConfigError = { kind: 'missing-env'; name: string };

// Fails fast if a required public variable is blank. VITE_API_BASE falls back to '/api/v1'
// (matching apiRequest's own default), but the payment variables have no safe default.
export function loadConfig(source?: EnvSource): Result<AppConfig, ConfigError> {
  const paymentApiUrl = getEnv('VITE_PAYMENT_API_URL', source);
  const paymentPublicKey = getEnv('VITE_PAYMENT_PUBLIC_KEY', source);
  if (!paymentApiUrl) return err({ kind: 'missing-env', name: 'VITE_PAYMENT_API_URL' });
  if (!paymentPublicKey) return err({ kind: 'missing-env', name: 'VITE_PAYMENT_PUBLIC_KEY' });
  return ok({
    apiBase: getEnv('VITE_API_BASE', source) ?? '/api/v1',
    paymentApiUrl,
    paymentPublicKey,
  });
}
```

`main.tsx` calls `loadConfig()` once; on `Err`, it renders a static Spanish "la aplicación no está configurada" message instead of mounting the store, so a missing env var fails loudly in deploy smoke checks rather than surfacing as a confusing runtime error later. `AppConfig` is passed down through a small React context (`ConfigProvider`) consumed only by `tokenize-card.ts` callers and nowhere else, keeping the public key out of Redux state (Requirement 8.5 only forbids persisting *card data*, but keeping config out of the store avoids it ever reaching `checkout:v1` by accident).

### 2. Redux store, slices and thunks

`store.ts` grows to:

```typescript
const rootReducer = combineReducers({
  product: productReducer,
  checkout: checkoutReducer,
  transaction: transactionReducer,
});

export function createAppStore(preloadedState?: Partial<RootState>) {
  return configureStore({
    reducer: rootReducer,
    preloadedState,
    middleware: (getDefault) => getDefault().concat(persistenceMiddleware),
  });
}
```

`main.tsx` resolves the preloaded state synchronously via `restoreSnapshot()` (Section 3) before calling `createAppStore`, so the first render already reflects any resumed step — no flash of Step 1 followed by a jump to Step 2.

**`product-slice.ts`**

```typescript
export interface ProductState {
  readonly items: Product[];
  readonly status: 'idle' | 'loading' | 'ready' | 'error';
  readonly selectedProductId: string | null;
  readonly quantity: number; // 1..maxQuantity(selected product)
}
```

- `fetchProducts()` (thunk) wraps `endpoints.getProducts()` (a `ResultAsync<Product[], ApiError>`), dispatches `productsLoading` / `productsLoaded` / `productsFailed`. Never throws; `ApiError` is mapped to a Spanish string only at the component boundary via `shared/api/error-messages.ts`, so the slice stores the raw `ApiError` and the component decides the copy (keeps the slice free of presentation strings, matches Requirement 14 which is about *where* text is shown, not what is stored).
- `selectProduct(id)` / `setQuantity(n)` reducers clamp `n` to `[1, min(stock, 5)]` using the pure `maxQuantity(stock)` helper from `checkout/validators` shared module — this clamp is the Property 1 target below.
- `confirmSelection()` reducer sets `app.step = 2` (step lives in `checkout` slice, see below) only when the selected product's stock is above 0.

**`checkout-slice.ts`** owns `step` (single source of truth for navigation, Requirement 3.1) plus:

```typescript
export interface CheckoutState {
  readonly step: 1 | 2 | 3 | 4;
  readonly productId: string | null;
  readonly quantity: number;
  readonly customer: CustomerDraft;       // persisted
  readonly delivery: DeliveryDraft;       // persisted
  // No Card_Data (number, cvc, expiry, holder) here: it lives in Card_Modal component state only
  readonly cardSummary: CardSummary | null; // persisted: brand + lastFour only
  readonly customerId: string | null;      // persisted
  readonly cardToken: string | null;       // in-memory only
  readonly acceptanceTokens: AcceptanceTokens | null; // in-memory only
  readonly fees: Fees | null;              // in-memory only
  readonly submit: { status: 'idle' | 'pending' | 'error'; error: ApiError | 'provider-rejected' | null };
}
```

Plain reducers: `setStep`, `updateCustomerField`, `updateDeliveryField`, `openEditFromSummary` (step 3 → 2, Requirement 9.6), `closeCardModal` (step 2 → 1, Requirement 5.3), `clearCheckout` (resets to initial, used by "Volver a la tienda" and the countdown, Requirement 12.2/12.7), `restartAfterResult` (keeps product/customer/delivery, drops transaction id and token, step → 2, Requirement 12.6), `restartAfterProviderError` (step → 2; keeps product, quantity, customer, delivery; sets `cardToken`, `acceptanceTokens`, `fees` to `null`, `submit` to idle; the transaction slice also drops its Payment_Attempt, Requirements 10.8). There is no reducer that accepts Card_Data.

**`checkout-thunks.ts` — `submitCardModal(card, form)`**: the HU-06 orchestration, built as a sequential `ResultAsync` chain so the whole flow is one `Result` with no `throw`. Card_Data is a plain argument (`CardData`: number, cvc, expMonth, expYear, holder) held by `CardModal` in component state (`useState`). It is passed to the thunk call, handed to `tokenizeCard` and dropped when the thunk returns. It is never placed in an action payload, the Redux state, `localStorage` or a log (Requirement 8.5, 8.10).

```typescript
// Same shape as the slice: ApiError comes through untouched, the two provider cases are strings.
type SubmitError = ApiError | 'provider-rejected' | 'provider-error';
// provider-rejected: tokenization answered 422 -> "Revisa los datos de tu tarjeta"
// provider-error:    any other tokenization failure, or a missing config or unknown brand

// The thunk receives the validated AppConfig as the thunk extra argument (undefined only in tests
// that build a store without a config). `card` is an argument only. Actions dispatched below carry
// the token, tokens, fees, customer id, card summary and installments, never `card`.
export function submitCardModal(
  card: CardData,
  form: { customer: CustomerDraft; installments: number },
): ThunkAction<Promise<Result<void, SubmitError>>, RootState, AppConfig | undefined, UnknownAction> {
  return (dispatch, getState, config) => {
    dispatch(submitStarted());
    const number = cardDigits(card.number); // digits only, spaces from the input mask removed
    const brand = detectBrand(number);
    const lastFour = lastFourDigits(number);
    if (config === undefined || brand === null) {
      dispatch(submitFailed('provider-error')); // no request is made
      return Promise.resolve(err('provider-error'));
    }
    const isStillPending = () => getState().checkout.submit.status === 'pending';
    return tokenizeCard({ ...card, number }, config)
      .map(({ token }) => token)
      .mapErr((e): SubmitError => (e.kind === 'rejected' ? 'provider-rejected' : 'provider-error'))
      .andThen((cardToken) =>
        ResultAsync.combine([
          endpoints.getAcceptanceTokens(),
          endpoints.getFees(),
          endpoints.upsertCustomer(form.customer),
        ]).map(([acceptanceTokens, fees, customer]) => ({
          cardToken, acceptanceTokens, fees, customerId: customer.id,
        })),
      )
      .match(
        (result) => {
          if (isStillPending()) {
            dispatch(submitSucceeded({
              cardToken: result.cardToken,
              acceptanceTokens: result.acceptanceTokens,
              fees: result.fees,
              customerId: result.customerId,
              cardSummary: { brand, lastFour },
              installments: form.installments,
            })); // step -> 3
            dispatch(attemptReset()); // a new Card_Token starts a new Payment_Attempt
          }
          return ok<void, SubmitError>(undefined);
        },
        (error) => {
          if (isStillPending()) {
            dispatch(submitFailed(error));
          }
          return err<void, SubmitError>(error);
        },
      );
  };
}
```

**Late responses.** If the user closes the modal while the submit runs, `closeCardModal` sets `submit.status` back to `idle`. When the chain settles, the thunk checks `submit.status === 'pending'` before dispatching anything. If it is not pending, it returns the `Result` without `submitSucceeded`, `submitFailed` or `attemptReset`, so a late answer never moves the app to step 3 or resets the Payment_Attempt.

`CardModal` clears all its own `useState` card values when the thunk resolves successfully and on unmount, so nothing sensitive outlives the modal. After a failed submit it clears only the CVC and keeps number, expiry and holder so the user can correct them. `tokenizeCard` is called **before** the acceptance-tokens/fees/customer calls so Card_Data reaches only the provider host and is already out of scope by the time any of our own API calls run. A re-submit after "Editar" (Requirement 8.9) or after the 502 recovery (Section 6) goes through this same thunk, so it always tokenizes again and refetches acceptance tokens and fees.

**`transaction-slice.ts` / `transaction-thunks.ts`** — see Sections 6 and 7 below (idempotent create and polling).

### 3. Persistence middleware and restore

`web/src/app/persistence/storage-schema.ts`:

```typescript
export const CHECKOUT_STORAGE_KEY = 'checkout:v1';
export const SNAPSHOT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface PersistedSnapshotV1 {
  readonly version: 1;
  readonly step: 1 | 2 | 3 | 4;
  readonly productId: string | null;
  readonly quantity: number;
  readonly customer: CustomerDraft;
  readonly delivery: DeliveryDraft;
  readonly cardSummary: CardSummary | null;
  readonly transactionId: string | null;
  readonly savedAt: number; // Date.now()
}

// Hand-written structural check (no extra schema library dependency). Rejects anything that is
// not exactly this shape — including extra keys, so a future field can never silently round-trip
// through an old client's storage.
export function parseSnapshot(raw: unknown): PersistedSnapshotV1 | null { /* ... */ }
```

`persistence-middleware.ts`:

```typescript
export const persistenceMiddleware: Middleware<object, RootState> =
  (store) => (next) => (action) => {
    const result = next(action);
    const snapshot = toSnapshot(store.getState()); // the ONLY place allowed to build a snapshot
    try {
      window.localStorage.setItem(CHECKOUT_STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
      // Requirement 13.11: swallow quota/availability errors, no user-visible error, no persistence this time.
    }
    return result;
  };

// The whitelist is total: it destructures only the fields below, so adding a field to
// CheckoutState or TransactionState does not leak into storage without a matching change here.
function toSnapshot(state: RootState): PersistedSnapshotV1 {
  return {
    version: 1,
    step: state.checkout.step,
    productId: state.checkout.productId,
    quantity: state.checkout.quantity,
    customer: state.checkout.customer,
    delivery: state.checkout.delivery,
    cardSummary: state.checkout.cardSummary,
    transactionId: state.transaction.id,
    savedAt: Date.now(),
  };
}
```

`restore-snapshot.ts` runs once, before `createAppStore`, and is deliberately synchronous and side-effect-light (no API calls — Requirement 13.10's product-id check happens later, inside `fetchProducts`'s success handler comparing `productId` against the fetched list, because the restore step has no network access yet):

```typescript
export function restoreSnapshot(now = Date.now()): Partial<RootState> | undefined {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(CHECKOUT_STORAGE_KEY);
  } catch {
    return undefined;
  }
  if (raw === null) return undefined;
  const parsed = Result.fromThrowable(JSON.parse, () => 'invalid-json' as const)(raw);
  return parsed.match(
    (value) => {
      const snapshot = parseSnapshot(value);
      if (snapshot === null) return undefined;
      if (now - snapshot.savedAt >= SNAPSHOT_MAX_AGE_MS) return undefined;
      const step = snapshot.step === 3 ? 2 : snapshot.step; // Requirement 13.7
      return {
        checkout: { ...initialCheckoutState, step, productId: snapshot.productId, quantity: snapshot.quantity, customer: snapshot.customer, delivery: snapshot.delivery, cardSummary: snapshot.cardSummary },
        transaction: { ...initialTransactionState, id: snapshot.transactionId },
      };
    },
    () => undefined,
  );
}
```

`restoreSnapshot` also returns `undefined` when the stored step is 4 and `transactionId` is null (Requirement 13.13), since polling needs the id. The `fetchProducts` thunk then runs the Requirement 13.10 check: if `checkout.step` is 2 or 4 and `checkout.productId` is not among the freshly fetched products, it dispatches `clearCheckout()` and the app falls back to Step 1 — this keeps the "is the stored product still real" question answered with live data instead of stale storage.

### 4. API client additions (`web/src/shared/api/endpoints.ts`)

Thin, typed wrappers over the existing `apiRequest`, one per route the SPA calls. No new transport logic — this just gives thunks typed response shapes instead of passing `path` strings around:

```typescript
export const endpoints = {
  getProducts: () => apiRequest<Product[]>('/products'),
  getFees: () => apiRequest<Fees>('/fees'),
  getAcceptanceTokens: () => apiRequest<AcceptanceTokensResponse>('/acceptance-tokens'),
  upsertCustomer: (body: CustomerDraft) =>
    apiRequest<CustomerResponse>('/customers', { method: 'POST', body }),
  createTransaction: (body: CreateTransactionBody, idempotencyKey: string) =>
    apiRequest<TransactionResponse>('/transactions', {
      method: 'POST',
      body,
      headers: { 'Idempotency-Key': idempotencyKey },
    }),
  getTransaction: (id: string) => apiRequest<TransactionDetailResponse>(`/transactions/${id}`),
};
```

`web/src/shared/api/error-messages.ts` maps `ApiError` to the fixed Spanish strings from Requirement 14, keyed by `code` (read from `ApiError.body.code` when `kind === 'http'`):

```typescript
const MESSAGES: Readonly<Record<string, string>> = {
  VALIDATION_ERROR: 'Revisa los datos ingresados.',
  MISSING_IDEMPOTENCY_KEY: 'Algo salió mal. Intenta de nuevo.',
  FORBIDDEN_ORIGIN: 'Algo salió mal. Intenta de nuevo.',
  PRODUCT_NOT_FOUND: 'Este producto ya no está disponible.',
  CUSTOMER_NOT_FOUND: 'Algo salió mal. Intenta de nuevo.',
  TRANSACTION_NOT_FOUND: 'No encontramos tu pago.',
  DELIVERY_NOT_FOUND: 'Algo salió mal. Intenta de nuevo.',
  ROUTE_NOT_FOUND: 'Algo salió mal. Intenta de nuevo.',
  INSUFFICIENT_STOCK: 'No hay unidades suficientes de este producto.',
  IDEMPOTENCY_KEY_IN_PROGRESS: 'Tu pago sigue en proceso.',
  PAYLOAD_TOO_LARGE: 'Algo salió mal. Intenta de nuevo.',
  UNSUPPORTED_MEDIA_TYPE: 'Algo salió mal. Intenta de nuevo.',
  IDEMPOTENCY_KEY_REUSED: 'Algo salió mal. Intenta de nuevo.',
  TOO_MANY_REQUESTS: 'Hiciste demasiadas solicitudes. Espera un momento e intenta de nuevo.',
  INTERNAL_ERROR: 'Algo salió mal. Intenta de nuevo.',
  PAYMENT_PROVIDER_ERROR: 'No pudimos procesar tu pago. Intenta de nuevo.',
};
const GENERIC = 'Algo salió mal. Intenta de nuevo.';
const NETWORK = 'No pudimos conectar con el servidor. Revisa tu conexión.';

export function describeApiError(error: ApiError): string {
  if (error.kind === 'network') return NETWORK;
  if (error.kind === 'invalid-json') return GENERIC;
  const code = isErrorEnvelope(error.body) ? error.body.code : undefined;
  return (code !== undefined ? MESSAGES[code] : undefined) ?? GENERIC;
}
```

This function never reads `error.body.message` (Requirement 10.11 / 14.5) — `isErrorEnvelope` narrows to `{ code: string }` only, the `message` property is not part of the narrowed type, so a developer cannot accidentally render it.

### 5. Card tokenization client (`web/src/shared/payment/tokenize-card.ts`)

Calls the provider directly from the browser with `fetch` (not `apiRequest`, which is hard-coded to `VITE_API_BASE`), using only the public key:

```typescript
export type TokenizeError = { kind: 'rejected' } | { kind: 'network' } | { kind: 'unexpected' };

export function tokenizeCard(
  card: { number: string; cvc: string; expMonth: string; expYear: string; holder: string },
  config: Pick<AppConfig, 'paymentApiUrl' | 'paymentPublicKey'>,
): ResultAsync<{ token: string }, TokenizeError> {
  return ResultAsync.fromPromise(
    fetch(`${config.paymentApiUrl}/tokens/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.paymentPublicKey}` },
      body: JSON.stringify({
        number: card.number,
        cvc: card.cvc,
        exp_month: card.expMonth,
        exp_year: card.expYear,
        card_holder: card.holder,
      }),
    }),
    (): TokenizeError => ({ kind: 'network' }),
  ).andThen((response) => {
    if (response.status === 422) return errAsync({ kind: 'rejected' } as const);
    if (!response.ok) return errAsync({ kind: 'unexpected' } as const);
    return ResultAsync.fromPromise(response.json(), (): TokenizeError => ({ kind: 'unexpected' })).andThen(
      (body) => (isTokenBody(body) ? okAsync({ token: body.data.id }) : errAsync({ kind: 'unexpected' } as const)),
    );
  });
}
```

This is the only module in `web/` that reads the Card_Data fields and the only one allowed to call `config.paymentApiUrl`. The Card_Data reaches it as an argument from `submitCardModal` and is dropped afterwards. No automated test can check "only this module reads the field" directly. The externally observable guarantees are tested instead: after a complete submission, neither `checkout:v1` nor the Redux state (`store.getState()`, serialized and scanned) contains the card number or CVC (Requirements 16.9, 16.10).

### 6. Idempotent create with retries (`transaction-thunks.ts` — `payTransaction()`)

A Payment_Attempt (one Card_Token, one Idempotency_Key, one body) is stored in `transaction.attempt` (memory only, never persisted, never in `checkout:v1`):

```typescript
interface PaymentAttempt { readonly key: string; readonly body: CreateTransactionBody }
// transaction.attempt: PaymentAttempt | null
```

`payTransaction()` creates the attempt only when none exists. Every later press of "Pagar $ X" for the same Card_Token reuses the stored key and body, so a press after a failure is the same attempt (Requirement 10.10). `attemptReset` (dispatched by `submitCardModal` on success, and by `restartAfterProviderError`, `restartAfterResult` and `clearCheckout`) sets `attempt` to `null`; that is the only way a new key is produced.

```typescript
const RETRY_DELAY_MS = 1000;
const MAX_RETRIES = 3;

export function payTransaction() {
  return async (dispatch: AppDispatch, getState: () => RootState): Promise<void> => {
    let attempt = getState().transaction.attempt;
    if (attempt === null) {
      attempt = { key: generateIdempotencyKey(), body: buildCreateTransactionBody(getState()) };
      dispatch(transactionSlice.actions.attemptStarted(attempt)); // new Card_Token => new key
    }
    dispatch(transactionSlice.actions.payStarted());
    const outcome = await attemptCreate(attempt.body, attempt.key, 0);
    dispatch(outcome.match(
      (transaction) => transactionSlice.actions.payApproved(transaction), // sets id/status/amounts/card, step -> 4
      (failure) => transactionSlice.actions.payFailed(failure),
    ));
  };
}

// Retry loop: recursion depth is bounded by MAX_RETRIES. The delay and the HTTP call are injected
// so this function is unit-testable without real timers.
async function attemptCreate(
  body: CreateTransactionBody,
  key: string,
  attempt: number,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<Result<TransactionResponse, PayFailure>> {
  const result = await endpoints.createTransaction(body, key);
  if (result.isOk()) return ok(result.value);
  const error = result.error;
  if (isCode(error, 409, 'IDEMPOTENCY_KEY_IN_PROGRESS') || isUnknownOutcome(error)) {
    if (attempt >= MAX_RETRIES) {
      return err(isUnknownOutcome(error) ? { kind: 'api', error } : { kind: 'still-in-progress' }); // Requirement 10.6, 10.9
    }
    await wait(RETRY_DELAY_MS);
    return attemptCreate(body, key, attempt + 1, wait); // same key, same body, never a new one
  }
  if (isCode(error, 409, 'INSUFFICIENT_STOCK')) return err({ kind: 'insufficient-stock', details: error.body });
  if (isCode(error, 502, 'PAYMENT_PROVIDER_ERROR')) return err({ kind: 'provider-error' }); // Requirement 10.8
  return err({ kind: 'api', error });
}

// Unknown outcome: the charge may exist. Network error, HTTP 5xx whose body is not an Error_Envelope, or a 2xx
// whose body is invalid or unreadable JSON (ApiError kind 'invalid-json'; the server may have created the charge).
// A 5xx WITH an Error_Envelope (500 INTERNAL_ERROR, 502 PAYMENT_PROVIDER_ERROR) is not unknown and is not retried.
function isUnknownOutcome(error: ApiError): boolean {
  return (
    error.kind === 'network' ||
    error.kind === 'invalid-json' ||
    (error.kind === 'http' && error.status >= 500 && !isErrorEnvelope(error.body))
  );
}
```

All retry triggers (409 in progress, network error, 5xx without envelope, 2xx with invalid JSON) share one counter and one delay: at most 3 resends, 1 s apart, same key and same body (Requirement 10.5).

Outcomes after the loop:

- `still-in-progress` (409 persists after the third resend): the reducer sets `step = 4` with `pollState: 'stuck'` so `StatusScreen` renders "Tu pago sigue en proceso" with "Consultar de nuevo", without starting a Poll_Cycle against a transaction id it does not have. "Consultar de nuevo" calls `retryPendingCreate()`, which resends the stored `attempt` (same key, same body) once. A 200 or 201 stores the transaction and starts polling. Another 409 keeps the stuck state. Once a transaction id exists, "Consultar de nuevo" starts a new Poll_Cycle instead (Section 7).
- `api` after exhausted network/5xx/invalid-json retries: `payFailed` leaves `attempt` in place, shows the network message ("No pudimos conectar con el servidor. Revisa tu conexión"; the thunk uses this message for every exhausted unknown outcome, including `invalid-json`, whose generic `describeApiError` text is not used here) and re-enables "Pagar $ X". Pressing it again calls `payTransaction()`, finds the stored attempt and sends the same key and body (Requirement 10.9, 10.10).
- `api` for 400/404/413/415/422/429/500 with the Error_Envelope: `describeApiError(error)`, button re-enabled, `attempt` kept, so the next press is the same Payment_Attempt.
- `insufficient-stock`: Summary_Screen shows the stock message; the attempt is kept but a return to Step 1 and a new selection goes through `submitCardModal`, which resets it.
- `provider-error` (502 `PAYMENT_PROVIDER_ERROR`): the Summary_Screen shows the Spanish message and "Intentar de nuevo". That button dispatches `restartAfterProviderError()` (Section 2): Step 2, product, quantity, Customer_Data and Delivery_Data kept, Card_Token and Acceptance_Tokens (and Fees) discarded, `attempt` reset, and the Card_Modal asks again for the card. The next `submitCardModal` re-tokenizes and refetches acceptance tokens and fees; the next `payTransaction()` finds `attempt === null` and mints a new key (Requirement 10.8).

Implementation notes for `payTransaction()` and `retryPendingCreate()` (these refine the sketch above; the code is the reference):
- **Currency guard.** After every `await`, the thunk compares `getState().transaction.attempt?.key` with the key it started with (by key, not by object reference). If they differ (`clearCheckout`, `restartAfterProviderError`, `restartAfterResult` or `attemptReset` ran meanwhile), it returns the result without dispatching anything, so a late response never changes `id`, `step` or `pay`. `attemptCreate` receives an `isCurrent()` callback and checks it after each `wait`, so it never resends after a reset.
- **Error shapes.** `PayFailure` is `ApiError | 'provider-error' | 'insufficient-stock'`. `409 INSUFFICIENT_STOCK` stays the original `ApiError` (the screen reads `details`). Exhausted unknown-outcome retries become `{ kind: 'network' }`. An exhausted 409 in progress becomes `payStuck`.
- **Incomplete state.** If the body cannot be built (missing product, customer, token or acceptance tokens), the thunk dispatches `payFailed('provider-error')`, sends nothing and creates no attempt or key.
- **`retryPendingCreate()`.** It sends the stored attempt once. A definite failure (stock, 502, envelope error) dispatches `payFailed` and `setStep(3)`, because the stuck screen cannot show it. It does nothing when `attempt` is `null`, a transaction id exists, or `pay` is pending.
- **Body.** `addressLine2` and `postalCode` are omitted when empty or blank. The body has no amount property.
- **Double press.** `payStarted` runs synchronously before the first `await`, so a second press sees `pay.status === 'pending'` and returns. "Editar" on the Summary_Screen is disabled while `pay` is pending, so no second key can be created for the same payment.

The key lives in `transaction.attempt` until `attemptReset` clears it: a successful `submitCardModal` (new Card_Token), `restartAfterProviderError`, `restartAfterResult` ("Intentar de nuevo" on the Status_Screen) or `clearCheckout` ("Volver a la tienda" and the countdown). The transaction slice handles the three checkout actions with `extraReducers`, so the reset needs no second dispatch from the component.

### 7. Polling (`transaction-thunks.ts` — `nextPollOutcome()` / `startPolling()`)

The scheduling (timers, cancellation) is kept separate from the pure decision of "what does this sequence of poll results mean", so the decision logic is unit- and property-testable without fake timers:

```typescript
export type PollDecision =
  | { kind: 'final'; detail: TransactionDetailResponse }
  | { kind: 'continue'; detail?: TransactionDetailResponse }
  | { kind: 'stuck'; detail?: TransactionDetailResponse }  // 30th poll still PENDING (or failed)
  | { kind: 'not-found' };                                 // stop immediately, show error variant

// Pure reducer over one poll result given how many polls have already run. No I/O.
// Only a 404 TRANSACTION_NOT_FOUND stops early. Network errors, HTTP 5xx and HTTP 429 TOO_MANY_REQUESTS
// count as one poll and polling continues, up to the 30th poll (Requirement 11.6).
export function nextPollOutcome(result: Result<TransactionDetailResponse, ApiError>, pollsSoFar: number): PollDecision {
  const exhausted = pollsSoFar + 1 >= MAX_POLLS;
  if (result.isOk()) {
    const detail = result.value;
    if (isFinalStatus(detail.status)) return { kind: 'final', detail };
    return exhausted ? { kind: 'stuck', detail } : { kind: 'continue', detail };
  }
  if (isCode(result.error, 404, 'TRANSACTION_NOT_FOUND')) return { kind: 'not-found' };
  // network | 5xx | 429 TOO_MANY_REQUESTS | any other failure: one counted poll, keep going
  return exhausted ? { kind: 'stuck' } : { kind: 'continue' };
}
```
`startPolling(transactionId, signal, options?)` is a thunk that takes an `AbortSignal` created per mount and keeps no module-level state. `options.delay` (default `abortableDelay`) replaces the wait between polls, so tests can run without timers. `abortableDelay(ms, signal)` owns the only `setTimeout` handle of a cycle: it clears it and resolves as soon as the signal aborts, so no timer survives an abort. `StatusScreen`'s `useEffect` cleanup calls `controller.abort()`, and the loop checks the signal after every await, before dispatching a late response (Requirement 11.8). A signal that is already aborted on entry dispatches nothing, not even `pollStarted`. The promise never rejects.

The first GET is sent immediately, then one every `POLL_INTERVAL_MS`. The thunk dispatches `pollStarted()` (pollState `polling`), `pollTicked(detail?)` after each `continue` (the slice stores the detail when present), and `pollSettled({ outcome, detail? })` with `outcome` `'final' | 'stuck' | 'not-found'` once the cycle ends:
```typescript
export function startPolling(transactionId: string, signal: AbortSignal, options: StartPollingOptions = {}) {
  const delay = options.delay ?? abortableDelay;
  return async (dispatch: AppDispatch): Promise<void> => {
    if (signal.aborted) return;
    dispatch(pollStarted());
    let polls = 0;
    while (!signal.aborted) {
      const result = await endpoints.getTransaction(transactionId);
      if (signal.aborted) return;
      const decision = nextPollOutcome(result, polls);
      polls += 1;
      if (decision.kind === 'continue') {
        dispatch(pollTicked(decision.detail));
        await delay(POLL_INTERVAL_MS, signal);
        continue;
      }
      dispatch(pollSettled(decision.kind === 'not-found'
        ? { outcome: 'not-found' }
        : { outcome: decision.kind, detail: decision.detail }));
      return;
    }
  };
}
```
`MAX_POLLS = 30`, `POLL_INTERVAL_MS = 2000` (Requirement 11.1, 11.2, 11.4). "Consultar de nuevo" (Requirement 11.5) dispatches a fresh `AbortController` and calls `startPolling` again; `polls` is local to the call, so it starts at 0.

### 8. CSP compatibility

No CSP header is set by the SPA (CloudFront owns it per `.kiro/steering/frontend-ui.md`); this design stays compatible with `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self' <payment API origin>` by construction:

- `vite.config.ts` sets `build.assetsInlineLimit: 0` (added if missing, kept if present, task 1.16), so any imported asset is emitted as a separate file and never as a `data:` URI.
- Brand logos (`CardBrandLogo.tsx`) are `.svg` files committed under `web/public/` and rendered as `<img src="/visa.svg">`, never as inline `<svg>` markup with embedded styles and never as `data:` URIs.
- Every component uses CSS Modules (`*.module.css`); no `styled-components`/`emotion`, no inline `<style>` tag, so `style-src 'self'` holds without `'unsafe-inline'`. The React `style` prop (used only for the countdown's numeric width, if needed) is allowed per the steering doc.
- `tokenize-card.ts` is the only `fetch` call targeting `VITE_PAYMENT_API_URL`; every other call goes through `apiRequest`, which targets `VITE_API_BASE` (same origin in production, since the API is served behind the same CloudFront distribution) — together these are exactly the two hosts `connect-src` allows.
- `index.html` is left with only `<script type="module" src="/src/app/main.tsx">` and no inline script/style, matching the existing file.

`bundle.test.ts` already scans `web/dist` for secret fixtures and hashed asset names; this design extends its intent (not its file, which Section "Testing Strategy" revisits) to also assert no `data:image` and no inline `<script>`/`<style>` survive the production build, closing Requirement 15.5/15.6 with a real build artifact instead of a lint rule alone.

### 9. Image generation script (`web/scripts/generate-images.ts`)

A hand-run devDependency-only script, never invoked by `build` or CI (Requirement 4.7):

```typescript
import sharp from 'sharp';
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const SOURCE_DIR = path.resolve(__dirname, 'source-images');
const OUTPUT_DIR = path.resolve(__dirname, '..', 'public', 'images');
const MAX_BYTES = 150 * 1024;

async function main(): Promise<void> {
  const failures: Array<{ file: string; bytes: number }> = [];
  for (const entry of readdirSync(SOURCE_DIR)) {
    const sku = path.parse(entry).name; // source file named after the seeded product sku
    const outputPath = path.join(OUTPUT_DIR, `${sku}.webp`);
    await sharp(path.join(SOURCE_DIR, entry)).webp({ quality: 80 }).toFile(outputPath);
    const bytes = statSync(outputPath).size;
    if (bytes >= MAX_BYTES) failures.push({ file: outputPath, bytes });
  }
  if (failures.length > 0) {
    for (const failure of failures) console.error(`${failure.file}: ${failure.bytes} bytes >= ${MAX_BYTES}`);
    process.exitCode = 1;
    return;
  }
  console.log(`Generated ${readdirSync(OUTPUT_DIR).length} image(s) under ${MAX_BYTES} bytes.`);
}

main();
```

Run by hand once per catalog change with `npx ts-node scripts/generate-images.ts` (or `tsx`, already a transitive dependency via `@swc/jest`'s ecosystem — `ts-node` is already a devDependency per `package.json`). `sharp` is added to `devDependencies`; `web/public/images/*.webp` is committed. `GET /products`'s seeded `imageUrl` values (for example `/images/sku-001.webp`) are the contract between the API seed data and this script's output file names — the script does not call the API, it just must be run against the same SKUs the seed uses.

### 10. CSS tokens

A single `web/src/shared/styles/tokens.css`, imported once from `main.tsx` (not from each component, to guarantee exactly one `:root` declaration):

```css
:root {
  --color-bg: #ffffff;
  --color-surface: #f4f4f5;
  --color-text: #18181b;
  --color-text-muted: #52525b;
  --color-primary: #0f766e;
  --color-primary-contrast: #ffffff;
  --color-danger: #b91c1c;
  --color-success: #15803d;
  --color-border: #d4d4d8;
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-6: 24px;
  --space-8: 32px;
  --radius-sm: 6px;
  --radius-md: 12px;
  --touch-target: 44px;
  --motion-duration: 240ms;
}

@media (prefers-reduced-motion: reduce) {
  :root {
    --motion-duration: 0ms;
  }
}
```

Every `*.module.css` file reads these variables (`padding: var(--space-4)`) instead of hard-coding values, and every transition/animation duration reads `var(--motion-duration)`, so Requirement 15.7 ("disable transitions and animations" under reduced motion) is satisfied by one media query instead of per-component checks. `--color-text` on `--color-bg` and `--color-primary-contrast` on `--color-primary` are chosen to clear 4.5:1 (Requirement 15.4); the actual contrast check is manual (no automated contrast-ratio test is proposed — see Testing Strategy) because jsdom has no real rendering/color engine.

## Data Models

### Persisted snapshot (`checkout:v1`)

| Field | Type | Notes |
|---|---|---|
| `version` | `1` | Bumped if the shape ever changes; `parseSnapshot` rejects any other value. |
| `step` | `1 \| 2 \| 3 \| 4` | Raw stored step; `3` is remapped to `2` only on restore, never on write. |
| `productId` | `string \| null` | |
| `quantity` | `number` | Validated to be a positive integer ≤ 5 on restore; otherwise the snapshot is discarded. |
| `customer` | `CustomerDraft` | `{ fullName, email, phone, documentType, documentNumber }` |
| `delivery` | `DeliveryDraft` | `{ recipientName, phone, addressLine1, addressLine2?, city, department, postalCode? }` |
| `cardSummary` | `{ brand: CardBrand; lastFour: string } \| null` | Never the number or CVC. |
| `transactionId` | `string \| null` | |
| `savedAt` | `number` | `Date.now()` at write time; entries ≥ 24 h old are discarded on restore. |

### In-memory-only Redux fields (never in `checkout:v1`)

`checkout.cardToken`, `checkout.acceptanceTokens`, `checkout.fees` and `transaction.attempt` (Idempotency_Key + request body). These exist only for the lifetime of the tab and are rebuilt from scratch (re-asking the user) after a reload, per Requirement 13.8 and D6/D7. Card_Data (number, cvc, expiry, holder) is not in Redux at all: it exists only in `CardModal` component state and as an argument of `submitCardModal`.

### Domain types reused from the API contract

`Product`, `Fees`, `AcceptanceTokensResponse`, `TransactionResponse`/`TransactionDetailResponse`, `CardBrand` (`'VISA' | 'MASTERCARD'`), `DocumentType` (`'CC' | 'CE' | 'NIT' | 'PP'`), `TransactionStatus` (`'PENDING' | 'APPROVED' | 'DECLINED' | 'VOIDED' | 'ERROR'`) mirror the shapes already defined in `api/src/domain` and `api/src/infrastructure/http/dto` — the web app declares its own copies in `web/src/shared/api/types.ts` (no cross-package import, since `web/` and `api/` are separate TypeScript projects) but keeps the field names and literal unions identical so `endpoints.ts` responses type-check against real API payloads in msw-backed tests.

## Error Handling

| Source | Representation | Handling |
|---|---|---|
| `apiRequest` (network, invalid JSON, HTTP 4xx/5xx) | `ApiError` (`neverthrow` `Err`) | Every thunk returns/dispatches the `ApiError` as data; `describeApiError` turns it into Spanish only at render time. No thunk throws. |
| Provider tokenization (422, other non-2xx, network) | `TokenizeError` (`'rejected' \| 'network' \| 'unexpected'`) | `'rejected'` → "Revisa los datos de tu tarjeta" and the modal stays open; anything else → generic retryable error, modal stays open (Requirement 8.6/8.7). |
| `POST /transactions` 409 `IDEMPOTENCY_KEY_IN_PROGRESS` | Retried up to 3 times with a 1 s delay, same key and body, then `{ kind: 'still-in-progress' }` | Step 4, "Tu pago sigue en proceso" with "Consultar de nuevo" (resends the same key once; never shown as a hard failure). |
| `POST /transactions` network error, HTTP 5xx without Error_Envelope, or 2xx with invalid/unreadable JSON body (`ApiError` kind `invalid-json`) (unknown outcome) | Same retry rule as the 409 row: 1 s delay, same key and body, max 3 resends, then `{ kind: 'api'; error }` | After the third resend: message "No pudimos conectar con el servidor. Revisa tu conexión", "Pagar $ X" re-enabled. Pressing it again is the same Payment_Attempt (same key, same body). |
| `POST /transactions` 409 `INSUFFICIENT_STOCK` | `{ kind: 'insufficient-stock'; details }` | Stays on Summary_Screen, shows the Spanish message with the available stock from `details`, button back to Product_Screen. |
| `POST /transactions` 502 `PAYMENT_PROVIDER_ERROR` | `{ kind: 'provider-error' }` | Stays on Summary_Screen with the Spanish message and "Intentar de nuevo". That button dispatches `restartAfterProviderError`: Step 2, product, quantity, Customer_Data and Delivery_Data kept, Card_Token, Acceptance_Tokens and Fees discarded, Payment_Attempt dropped, card asked again. The next submit re-tokenizes and refetches acceptance tokens and fees; the next pay uses a new key. |
| `POST /transactions` 400/404/413/415/422/429/500 with Error_Envelope | `{ kind: 'api'; error }` | `describeApiError(error)`, pay button re-enabled, Payment_Attempt kept (next press = same key and body). A new key exists only after a new Card_Token. |
| Poll failure (network, 5xx, 429 `TOO_MANY_REQUESTS`) | Counted as one poll, loop continues (`nextPollOutcome` → `'continue'`) | No error surfaced per poll; only 30 consecutive non-final polls show "Tu pago sigue en proceso". |
| Poll 404 `TRANSACTION_NOT_FOUND` | `nextPollOutcome` → `'not-found'` | Polling stops, error variant shown immediately. |
| `localStorage.setItem`/`getItem` throwing (quota, privacy mode) | Caught at the point of use | Persistence silently skipped; no user-visible error (Requirement 13.11). |
| Malformed/expired/missing `checkout:v1` | `restoreSnapshot` returns `undefined` | App starts at Step 1 with initial state, as if no snapshot existed. |

`error.body.message` is never read anywhere in `web/` — `describeApiError` and the error-envelope type guard both work only with `code`, which is the mechanism that keeps Requirement 10.11/14.5 true by type, not by convention alone (there is no `message` field on the narrowed `ErrorEnvelope` type `isErrorEnvelope` produces).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system. The properties below are implemented with `fast-check`, at least 100 iterations each, tagged `Feature: checkout-web, Property N: <title>`.*

### Property 1: Quantity is always clamped to [1, min(stock, 5)]

For any non-negative integer `stock` and any integer `requested` quantity, `clampQuantity(requested, stock)` returns a value `q` such that `1 <= q <= min(stock, 5)` whenever `stock >= 1`, and the product detail's quantity control never renders a value outside that range for any `stock`.

**Validates: Requirements 2.2, 2.3, 2.4**

### Property 2: Luhn check accepts constructed-valid numbers and rejects single-digit mutations

For any digit string generated to satisfy the Luhn checksum, `passesLuhn(number)` is `true`; for any such valid number with exactly one digit replaced by a different digit, `passesLuhn(mutated)` is `false` whenever the mutation changes the checksum outcome.

**Validates: Requirements 6.5**

### Property 3: Brand detection matches the prefix/length table exactly

For any digit string, `detectBrand(number)` returns `'VISA'` if and only if the string starts with `4` and its length is 13, 16 or 19; it returns `'MASTERCARD'` if and only if the string starts with a prefix in `51`-`55` or `2221`-`2720` and its length is 16; otherwise it returns `null`.

**Validates: Requirements 6.2, 6.3, 6.4**

### Property 4: Card holder validator accepts exactly the allowed alphabet and length

For any string, `isValidCardHolder(value)` is `true` if and only if its length is between 5 and 50 and every character is a letter (including accented letters and `ñ`) or a space.

**Validates: Requirements 6.7**

### Property 5: Expiry validator accepts exactly the allowed window

For any month/year pair and any reference "current month", `isValidExpiry(mmYY, referenceMonth)` is `true` if and only if the expiry is not strictly before the reference month and not more than 15 years after it.

**Validates: Requirements 6.8**

### Property 6: CVC and installment validators accept exactly their declared ranges

For any string, `isValidCvc(value)` is `true` if and only if it is exactly 3 digits. For any integer, `isValidInstallments(value)` is `true` if and only if it is between 1 and 36 inclusive.

**Validates: Requirements 6.9, 6.10**

### Property 7: Document number validator depends only on the paired document type

For any document type in `{CC, CE, NIT, PP}` and any candidate string, `isValidDocumentNumber(type, value)` is `true` if and only if the string matches that type's rule (`CC`/`CE`: 6-10 digits; `NIT`: 9-10 digits; `PP`: 6-12 alphanumeric characters), independent of what the string would validate as under any other type.

**Validates: Requirements 7.3, 7.4, 7.5**

### Property 8: Contact and address validators accept exactly their declared length/format ranges

For any string, `isValidFullName`, `isValidEmail`, `isValidPhone`, `isValidAddressLine1`, `isValidAddressLine2`, `isValidCity` and `isValidPostalCode` each return `true` if and only if the input satisfies its declared length and character-format rule from Requirement 7.1, 7.2 and 7.6.

**Validates: Requirements 7.1, 7.2, 7.6**

### Property 9: Money formatting round-trips to the same integer cents

For any non-negative integer `cents`, parsing the digits out of `formatCop(cents)` (stripping `$`, `.` and spaces) and re-forming an integer reproduces `cents / 100` rounded to a whole peso, and `formatCop` never emits a decimal separator or a currency code other than the `$` prefix.

**Validates: Requirements 1.3, 9.3**

### Property 10: Summary total is always subtotal plus base fee plus delivery fee

For any non-negative integer unit price, any integer quantity between 1 and 5, and any two non-negative integer fees, `computeTotal(price, quantity, baseFee, deliveryFee)` equals `price * quantity + baseFee + deliveryFee`, computed with integer arithmetic only.

**Validates: Requirements 9.4**

### Property 11: The pay button is enabled if and only if both checkboxes are checked

For any pair of boolean checkbox states `(termsChecked, personalAuthChecked)`, `isPayEnabled(termsChecked, personalAuthChecked)` is `true` if and only if both are `true`.

**Validates: Requirements 9.8**

### Property 12: API error codes map to a fixed Spanish message, and unknown codes fall back to the generic message

For any `code` string, `describeApiError` applied to an `ApiError` carrying that code returns the exact fixed Spanish message for every code present in the Error_Catalog, and returns the generic "Algo salió mal. Intenta de nuevo" message for any `code` not present in the catalog; for a `network` error it always returns "No pudimos conectar con el servidor. Revisa tu conexión"; the returned string is never equal to the error's `message` field for any input that includes one.

**Validates: Requirements 14.1, 14.2, 14.3, 10.9, 10.11, 14.5**

### Property 13: The poll-outcome reducer always terminates within 30 ticks and classifies correctly

For any sequence of up to 30 simulated poll results, each either a network failure, an HTTP 5xx failure, an HTTP 429 `TOO_MANY_REQUESTS` failure, a `PENDING` transaction, a transaction with a `FinalStatus`, or a 404 `TRANSACTION_NOT_FOUND`, repeatedly applying `nextPollOutcome` to the sequence produces `'continue'` for every non-final, non-404 result before the 30th, produces `'final'` on the first result carrying a `FinalStatus` (and no further outcomes are computed after it), produces `'not-found'` on the first 404 (and no further outcomes are computed after it), and produces `'stuck'` if no `'final'` or `'not-found'` occurred within 30 results.

**Validates: Requirements 11.2, 11.3, 11.4, 11.6, 11.7**

### Property 14: The persisted snapshot never contains card data and always contains exactly the whitelisted fields

For any reachable `RootState` (generated by applying an arbitrary sequence of valid actions over the real reducers, including ones that set the card token, acceptance tokens, fees and a Payment_Attempt; the generators contain no Card_Data action because no reducer accepts Card_Data), `toSnapshot(state)` contains no key named `number`, `cvc`, `expiry`, `holder`, `cardToken`, `acceptanceTokens` or `attempt` at any depth, and its own keys are exactly `{version, step, productId, quantity, customer, delivery, cardSummary, transactionId, savedAt}`.

**Validates: Requirements 13.2, 13.3**

### Property 15: Restoring a snapshot never produces step 3, and a stale snapshot is always discarded

For any stored step in `{1, 2, 3, 4}`, the step recorded by `restoreSnapshot` is `2` if the stored step was `3`, and otherwise equal to the stored step. For any `savedAt` timestamp and any "now" such that `now - savedAt >= 24h`, `restoreSnapshot` returns `undefined` regardless of the rest of the snapshot's content; for any `savedAt` such that `now - savedAt < 24h` and an otherwise well-formed snapshot, `restoreSnapshot` returns a defined state.

**Validates: Requirements 13.6, 13.7**

## Testing Strategy

Per `.kiro/steering/testing.md`, `web/` targets ≥80% statements/branches/functions/lines overall (90% working target), with `web · logic` (validators, formatters, the poll-outcome reducer) at effectively 100% through the property tests above plus a handful of named edge-case examples (empty string, maximum-length boundary, non-ASCII input for the holder validator).

| Layer | What | Tool | Representative cases (examples, not properties) |
|---|---|---|---|
| Validators/formatters | Properties 1-10 above | Jest + `fast-check`, ≥100 runs each | `4242 4242 4242 4242` → VISA; `5555 5555 5555 4444` → MASTERCARD; `37...` (AMEX) → rejected; one-digit Luhn mutation → rejected; expiry in the current month → valid, previous month → invalid |
| `error-messages.ts` | Property 12 | Jest + `fast-check` | Each literal code in the Error_Catalog table individually, to pin the exact Spanish string (not just "is in the map") |
| `nextPollOutcome` | Property 13 | Jest + `fast-check` | 404 on the first poll; `PENDING` for 29 polls then `APPROVED`; all 30 `PENDING` |
| `toSnapshot` / `restoreSnapshot` | Properties 14, 15 | Jest + `fast-check` (state built via an action-sequence arbitrary over the real reducers) | Snapshot with step 3 restores to step 2; snapshot aged exactly at the 24h boundary; malformed JSON; extra unknown key present |
| `product-slice`, `checkout-slice`, `transaction-slice` reducers/thunks | Every success/error/idempotent-replay/retry-exhausted branch | Jest + msw (mocking `/api/v1/*` and the provider tokenization endpoint) | fetchProducts success/429/network; submitCardModal success/422/other-failure; payTransaction success/409-then-success/409×3/insufficient-stock/provider-error; startPolling with fake timers advancing through `continue`→`final`, `continue`×30→`stuck`, and 429 or 5xx polls counted and followed by `final` |
| Create retries and Payment_Attempt (Requirements 10.5, 10.9, 10.10, 16.11) | Network error, 5xx without Error_Envelope and 2xx with invalid JSON (`invalid-json`) resend with the same key and body after 1 s, max 3 | Jest + msw + fake timers, recording the `Idempotency-Key` header and body of each request | (a) network error ×1 then 201: two requests, identical key and body; (b) 503 without envelope ×4: 1 + 3 requests all identical, then the network message shown and "Pagar $ X" enabled; (c) pressing the re-enabled button sends the same key and body again; (d) 500 with Error_Envelope is not retried; (e) a new Card_Token (resubmit of the modal) produces a different key; (f) 201 with an unreadable body ×1 then 201 valid: two requests, identical key and body; (g) 200 with invalid JSON ×4: 1 + 3 identical requests, then the network message (not the generic one) shown and "Pagar $ X" enabled with the same attempt |
| 502 recovery (Requirement 10.8) | "Intentar de nuevo" after `PAYMENT_PROVIDER_ERROR` | Jest + RTL + msw | Step becomes 2; product, quantity, Customer_Data and Delivery_Data still in the store and shown; `cardToken`, `acceptanceTokens`, `fees`, `attempt` are `null`; card fields empty; next submit calls tokenization, `GET /acceptance-tokens` and `GET /fees` again; the next `POST /transactions` carries a different key |
| Redux state holds no Card_Data (Requirement 16.10) | After a complete Card_Modal submission, `JSON.stringify(store.getState())` contains neither the card number nor the CVC, and no dispatched action payload (captured by a spy middleware) contains them | Jest + RTL + `user-event` | Fill the modal with the fake card `4242424242424242` / CVC `123`, submit against msw, assert both strings are absent from the state and from every recorded action |
| Screens and modal | Render, validation errors on blur, disabled states, focus movement, Esc/close, reduced-motion branch | Jest + RTL + `user-event` | Card_Modal: submit with one invalid field focuses that field and sends no request; Summary_Screen: pay button disabled until both checkboxes checked; Status_Screen: shows "Procesando tu pago" then the approved variant after a mocked final poll |
| Persistence invariant through the UI | `checkout:v1` never contains the card number/CVC after a full Card_Modal submission | Jest + RTL + `user-event`, inspecting `localStorage` directly | Fill the modal with a valid card, submit, assert `JSON.parse(localStorage.getItem('checkout:v1'))` has no `number`/`cvc` key anywhere |
| Build/CSP artifact | No `data:image`, no inline `<script>`/`<style>`, no secret fixtures in `web/dist` | Jest (`@jest-environment node`), extends the existing `bundle.test.ts` | Reuses the existing build-and-scan fixture; `APP_MARKER` is updated to a string the real `ProductList` renders (for example the "Agotado" label or a product name from seeded fixture data) once Step 1 stops being the placeholder page |
| Config | `loadConfig` fails closed on a missing payment variable | Jest, example-based (small, fixed input set — not a PBT candidate per the decision guide: behavior is a 3-branch fixed check, not meaningfully randomizable) | Missing `VITE_PAYMENT_API_URL`; missing `VITE_PAYMENT_PUBLIC_KEY`; all three present |

**Explicitly not property-tested** (per the PBT decision guide in the workflow): the Image_Script (`generate-images.ts`) is a one-shot file-producing script run against a fixed, small set of source images — tested, if at all, with a single integration run asserting the output files exist and are below 150 KB, not with generated inputs. Modal focus-trap/scroll-lock behavior, the Material-style slide animation, and visual contrast are UI/rendering concerns verified with RTL examples and manual/visual QA, not universal properties. The 409-retry timing and idempotency-key lifecycle use a small, fully enumerable set of transitions (success, retry-then-success, retry-exhausted) better pinned down with named example tests than with 100 random iterations that would mostly exercise the same three branches.
