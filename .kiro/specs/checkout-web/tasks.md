# Implementation Plan: checkout-web

## Overview

The plan builds the `web/` SPA on the existing skeleton (`createAppStore`, `apiRequest`, `getEnv`, Jest, `bundle.test.ts`). The language is TypeScript (strict), with React 18, Redux Toolkit, neverthrow, CSS Modules, Jest, React Testing Library, msw and `fast-check`.

Work is grouped into exactly three branches, one pull request each. Every branch ends with a checkpoint task and a MANUAL task for the developer.

1. `feat/web-foundation-catalog`: design tokens, layout, store, persistence middleware, API client additions, config module, the four product images, CSP build test (CSP-01), screen 1.
2. `feat/web-checkout-flow`: payment modal with card and delivery validation, tokenization, summary with fees and terms, idempotent create with retries (WEB-01), polling, status screen, return to the catalog.
3. `feat/web-polish`: responsive pass 320 to 1440 px, accessibility, multi-browser fixes, README web section.

Rules that apply to every task:
- Agents never commit, push, run `terraform` or use AWS credentials. The developer does these in the MANUAL tasks.
- Test fixtures use readable fake values only: `pub_test_fake` for the public key, `tok_test_fake` for the card token, and Luhn-valid test card numbers. No real key or real token appears anywhere.
- The payment provider's company name and documentation links never appear in code, tests, fixtures, comments or docs. Use the generic word `payment`.
- Card number, CVC, expiry and holder never reach Redux state, action payloads, `localStorage`, logs, URLs or our API. They live only in `CardModal` component state and travel as a plain argument to `submitCardModal(card, form)`.
- UI text is in Spanish. Code, identifiers, comments and commits are in English.
- Property tests use `fast-check`, at least 100 runs, tagged `Feature: checkout-web, Property N: <title>`.

## Tasks

- [ ] 1. Branch `feat/web-foundation-catalog`: foundation and screen 1
  - [x] 1.1 Create design tokens, global styles and layout shell
    - Add `web/src/shared/styles/tokens.css` with the `:root` custom properties from the design (colors, spacing, radius, `--touch-target: 44px`, `--motion-duration`) and a `prefers-reduced-motion` block that disables transitions and animations.
    - Add a global base stylesheet (box-sizing, system font stack, focus-visible outline, no horizontal overflow) and import both once from `main.tsx`.
    - Add the layout shell styles in `App.module.css` (header, main container, flexbox/grid helpers). CSS Modules only, no inline `<style>`, no CSS-in-JS.
    - _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 15.7_

  - [x] 1.2 Implement the config module
    - Create `web/src/app/config.ts` with `AppConfig`, `ConfigError` and `loadConfig(source?)` returning a neverthrow `Result`. `VITE_API_BASE` falls back to `/api/v1`; `VITE_PAYMENT_API_URL` and `VITE_PAYMENT_PUBLIC_KEY` are required.
    - Add a `ConfigProvider` and `useConfig` hook. On `Err`, `main.tsx` renders a static Spanish "la aplicación no está configurada" message instead of mounting the store.
    - Write example-based Jest tests: missing `VITE_PAYMENT_API_URL`, missing `VITE_PAYMENT_PUBLIC_KEY`, all present (using `pub_test_fake`), default `VITE_API_BASE`.
    - _Requirements: 8.2, 15.8, 16.4, 16.5, 16.7_

  - [x] 1.3 Add API client additions and error messages
    - Create `web/src/shared/api/types.ts` with `Product`, `Fees`, `AcceptanceTokensResponse`, `TransactionResponse`, `TransactionDetailResponse`, `CardBrand`, `DocumentType`, `TransactionStatus`, matching the field names in `.kiro/steering/api-contract.md`.
    - Create `web/src/shared/api/endpoints.ts` with typed wrappers over `apiRequest`: `getProducts`, `getFees`, `getAcceptanceTokens`, `upsertCustomer`, `createTransaction` (sends the `Idempotency-Key` header), `getTransaction`.
    - Create `web/src/shared/api/error-messages.ts` with `describeApiError(error)`: fixed Spanish message per `code` from the Error_Catalog, generic fallback, network message, and a type guard that narrows to `{ code }` only so `message` is never read.
    - Create `web/src/shared/api/idempotency-key.ts` with `generateIdempotencyKey()` using `crypto.randomUUID()`.
    - Write example tests that pin each literal code to its exact Spanish string, plus msw-backed tests for each endpoint wrapper.
    - _Requirements: 10.2, 10.9, 10.11, 14.1, 14.2, 14.3, 14.4, 14.5, 16.5, 16.6_

  - [x]* 1.4 Write property test for error message mapping
    - **Property 12: API error codes map to a fixed Spanish message, and unknown codes fall back to the generic message**
    - **Validates: Requirements 14.1, 14.2, 14.3, 10.9, 10.11, 14.5**

  - [x] 1.5 Implement money formatter and quantity clamp
    - Create `web/src/features/checkout/validators/money-format.ts` with `formatCop(cents)` producing `$ 120.000` (es-CO, no decimals, integer cents in, whole pesos out).
    - Create `clampQuantity(requested, stock)` and `maxQuantity(stock)` (`min(stock, 5)`) in the same validators folder.
    - Write example tests: `0`, `12000000` cents, boundary values, stock 0, stock 3, stock 9.
    - _Requirements: 1.3, 2.2, 9.3, 16.2_

  - [x]* 1.6 Write property test for quantity clamping
    - **Property 1: Quantity is always clamped to [1, min(stock, 5)]**
    - **Validates: Requirements 2.2, 2.3, 2.4**

  - [x]* 1.7 Write property test for money formatting
    - **Property 9: Money formatting round-trips to the same integer cents**
    - **Validates: Requirements 1.3, 9.3**

  - [x] 1.8 Implement Redux slices and wire the store
    - Create `product-slice.ts` (`items`, `status`, `selectedProductId`, `quantity`; `selectProduct`, `setQuantity` clamped through `clampQuantity`).
    - Create `checkout-slice.ts` with `step` as the single navigation source, the customer and delivery drafts, `cardSummary` (brand and last four only), `customerId`, `cardToken`, `acceptanceTokens`, `fees`, `submit`, and the reducers `setStep`, `confirmSelection`, `openEditFromSummary`, `closeCardModal`, `clearCheckout`, `restartAfterResult`, `restartAfterProviderError`. The slice has no `card` field and no reducer or action that accepts Card_Data (number, CVC, expiry, holder).
    - Create `transaction-slice.ts` with `id`, `status`, amounts, card summary, `pollState` and `attempt` (`PaymentAttempt { key, body }`, memory only, never persisted) with the reducers `attemptStarted` and `attemptReset`.
    - Extend `web/src/app/store.ts` with the three reducers and an optional `preloadedState`. Keep `app-slice.ts` working and update `store.test.ts`.
    - Write reducer unit tests for every reducer, including `clearCheckout` and `restartAfterResult` keeping product, customer and delivery. `restartAfterProviderError` sets step 2, keeps product, quantity, Customer_Data and Delivery_Data, and sets `cardToken`, `acceptanceTokens`, `fees` to `null`, `submit` to idle and drops `attempt`. The transaction slice resets `attempt` through `extraReducers` on `restartAfterResult`, `restartAfterProviderError` and `clearCheckout`; `submitCardModal` dispatches `attemptReset` on success.
    - _Requirements: 2.5, 3.1, 5.3, 8.5, 8.10, 9.6, 10.8, 10.10, 12.2, 12.6, 12.7, 16.5_

  - [x] 1.9 Implement persistence middleware and restore
    - Create `web/src/app/persistence/storage-schema.ts` (`CHECKOUT_STORAGE_KEY = 'checkout:v1'`, `SNAPSHOT_MAX_AGE_MS`, `PersistedSnapshotV1`, strict `parseSnapshot` that rejects extra keys, wrong version and invalid quantity).
    - Create `persistence-middleware.ts` with the total whitelist `toSnapshot(state)` and a `try/catch` that silently skips `setItem` failures.
    - Create `restore-snapshot.ts`: safe `getItem`, safe JSON parse with `Result.fromThrowable`, schema validation, 24 h expiry that removes the entry, step 3 remapped to 2, step 1, 2 and 4 unchanged, and a stored step 4 without a transaction id discarded (start at step 1). Attach the middleware in `createAppStore`.
    - Write example tests: malformed JSON, missing entry, unknown extra key, entry aged exactly 24 h, step 4 with a null transaction id, `getItem` and `setItem` throwing, only the key `checkout:v1` read or written.
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.11, 13.12, 13.13_

  - [x]* 1.10 Write property test for snapshot whitelist
    - **Property 14: The persisted snapshot never contains card data and always contains exactly the whitelisted fields**
    - Generators build checkout states without any `checkout.card` field (the slice has none). Card-like strings (numbers, CVC, tokens) are injected only into allowed free-text fields to prove the whitelist and the schema never emit a card or token key.
    - **Validates: Requirements 13.2, 13.3**

  - [x]* 1.11 Write property test for snapshot restore
    - **Property 15: Restoring a snapshot never produces step 3, and a stale snapshot is always discarded**
    - **Validates: Requirements 13.6, 13.7**

  - [x] 1.12 Add product images and the image script
    - Add `sharp` and `fast-check` to `devDependencies` in `web/package.json` and update `package-lock.json`.
    - Read the four seeded SKUs and `imageUrl` values from the API seed data, and create four original source images in `web/scripts/source-images/`, named after the SKUs.
    - Create `web/scripts/generate-images.ts`: converts each source into `web/public/images/<sku>.webp` with `sharp`, prints the width and height of each file, and exits with a non-zero status naming any file at or above 150 KB. Do not call it from `build`, `test` or CI.
    - Run the script by hand once and keep the four generated WebP files in `web/public/images/` for the developer to commit. Record each file's dimensions for the product components.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8_

  - [x] 1.13 Add an integration test for the committed images
    - Write a Jest test (`@jest-environment node`) that asserts four WebP files exist in `web/public/images/`, each is below 150 KB and each name matches a seeded `imageUrl`.
    - _Requirements: 4.3, 4.4, 4.6, 4.7_

  - [x] 1.14 Implement screen 1 (catalog and detail) and the app shell
    - Create `fetchProducts()` in `product-thunks.ts` (neverthrow, no throw) and the 13.10 check: if the restored step is 2 or 4 and `productId` is missing from the new list, dispatch `clearCheckout()`.
    - Create `ProductList`, `ProductCard`, `ProductDetail` and `Skeletons` with CSS Modules: skeleton cards with final dimensions, price via `formatCop`, "Agotado" cards that cannot be selected, Spanish error with "Reintentar", `width`/`height`/`alt` on every image from the generated dimensions, `loading="lazy"` below the first visible row, quantity control 1 to `min(stock, 5)` with the disabled limits, and "Comprar" dispatching `confirmSelection`.
    - Replace `App.tsx` with a step switch (`1`/`2` Product_Screen, `3` and `4` placeholders that later tasks fill) and move focus to the first interactive element when the step changes. Keep the URL at `/`.
    - Update `main.tsx`: `loadConfig`, `restoreSnapshot`, `createAppStore(preloaded)`, `ConfigProvider`, global styles. Delete the placeholder page.
    - Refetch `GET /products` whenever the Product_Screen is shown again after a later step.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 3.1, 3.2, 3.3, 3.4, 13.10_

  - [x] 1.15 Write tests for screen 1 and the app shell
    - RTL + user-event + msw: skeletons while pending, cards after success, "Agotado" not selectable, error then "Reintentar" resend, quantity limits and disabled controls, "Comprar" sets step 2, refetch when returning, focus moves on step change, URL stays `/`, 13.10 clears state when the stored product is gone.
    - Update `App.test.tsx`, `hooks.test.tsx` and `store.test.ts` for the new shell.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 3.2, 3.4, 13.10, 16.1, 16.6_

  - [x] 1.16 Implement CSP-01: CSP-safe build and dist scan test
    - Set `build.assetsInlineLimit: 0` in `web/vite.config.ts` (keep it if present).
    - Add the VISA and MasterCard logos and the icons as SVG files in `web/public/` (no inline `<svg>` with styles, no `data:` URIs). Fonts are the system stack.
    - Update `APP_MARKER` in `web/src/tooling/bundle.test.ts` to text the real Product_Screen renders in the emitted JavaScript, and keep the secret-fixture scan.
    - Extend `bundle.test.ts` (`@jest-environment node`) to build the app and scan `web/dist` for `data:image`, inline `<script>` and inline `<style>`, failing if any is found.
    - Update `.github/workflows/ci.yml` so the web job runs this dist scan after `vite build` (the agent edits the workflow file only; it does not run it).
    - _Requirements: 15.5, 15.6, 16.3_

  - [x] 1.17 Remove delivered items from the backlog
    - Edit `.kiro/plans/backlog.md`: delete the entries `WEB-01` and `CSP-01` from the `checkout-web` section, since both now exist in this `tasks.md` (tasks 2.19 and 1.16). Delete any "product images" entry in that section if present; the file has none today, so only note it in the final message.
    - Leave `DOC-01` and the other sections untouched.
    - _Requirements: 10.5, 10.6, 15.5, 15.6_

  - [x] 1.18 Checkpoint - branch 1 quality gate
    - Inside `web/` run `npm run lint`, `npx tsc --noEmit`, `npm test -- --coverage` (global threshold 80 for statements, branches, functions and lines) and `npm run build`.
    - Scan `web/dist` for `data:image`, inline `<script>` and inline `<style>` (the CSP dist scan from 1.16).
    - From the repository root run `bash scripts/check-forbidden-words.sh`; it must report nothing.
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 16.1, 16.4, 16.8, 15.5, 15.6_

  - [ ] 1.19 MANUAL (user): ship branch 1
    - Create and commit on `feat/web-foundation-catalog` with Conventional Commits in English, push, and open the pull request.
    - Wait for green CI, squash merge to `master`, and approve the deploy in the `production` environment.
    - On the deployed URL: the four products show with images and prices, "Agotado" and quantity limits behave, the browser console shows zero CSP violations, and a reload keeps the same screen.
    - Agents do none of this: no commit, push, terraform or AWS credentials.

- [ ] 2. Branch `feat/web-checkout-flow`: modal, summary, pay, polling and status
  - [x] 2.1 Implement card validators (Luhn, brand, mask)
    - Create `luhn.ts` (`passesLuhn`), `card-brand.ts` (`detectBrand`: VISA 13/16/19 digits starting with 4; MasterCard 16 digits with prefix 51 to 55 or 2221 to 2720; otherwise `null`), and `card-mask.ts` (groups of 4 while typing, `VISA •••• 4242` masked display).
    - Write example tests: `4242 4242 4242 4242` VISA, `5555 5555 5555 4444` MasterCard, AMEX-style `37…` rejected, one-digit Luhn mutation rejected.
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 9.5, 16.2_

  - [x]* 2.2 Write property test for Luhn
    - **Property 2: Luhn check accepts constructed-valid numbers and rejects single-digit mutations**
    - **Validates: Requirements 6.5**

  - [x]* 2.3 Write property test for brand detection
    - **Property 3: Brand detection matches the prefix/length table exactly**
    - **Validates: Requirements 6.2, 6.3, 6.4**

  - [x] 2.4 Implement holder, expiry, CVC and installments validators
    - Create `card-holder.ts` (5 to 50 letters including accents and ñ, plus spaces), `expiry.ts` (`MM/AA`, not before the current month, at most 15 years ahead, reference month injectable), `cvc.ts` (exactly 3 digits) and an `isValidInstallments` (1 to 36).
    - Write example tests for boundaries: empty string, 4 and 5 characters, 50 and 51 characters, non-ASCII holder, current month valid, previous month invalid, 15 years boundary.
    - _Requirements: 6.7, 6.8, 6.9, 6.10, 16.2_

  - [x]* 2.5 Write property test for card holder
    - **Property 4: Card holder validator accepts exactly the allowed alphabet and length**
    - **Validates: Requirements 6.7**

  - [x]* 2.6 Write property test for expiry
    - **Property 5: Expiry validator accepts exactly the allowed window**
    - **Validates: Requirements 6.8**

  - [x]* 2.7 Write property test for CVC and installments
    - **Property 6: CVC and installment validators accept exactly their declared ranges**
    - **Validates: Requirements 6.9, 6.10**

  - [x] 2.8 Implement document, contact and address validators
    - Create `document-number.ts` (`isValidDocumentNumber(type, value)`: CC/CE 6 to 10 digits, NIT 9 to 10 digits, PP 6 to 12 alphanumeric), `contact.ts` (full name 3 to 80, email at most 120, phone 10 digits starting with 3), `address.ts` (line 1 5 to 120, line 2 at most 60, city 2 to 60, postal code 6 digits optional) and `departments.ts` (32 departments plus "Bogotá D.C.").
    - Write example tests for each boundary and for the closed department list.
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.9, 16.2_

  - [x]* 2.9 Write property test for document numbers
    - **Property 7: Document number validator depends only on the paired document type**
    - **Validates: Requirements 7.3, 7.4, 7.5**

  - [x]* 2.10 Write property test for contact and address validators
    - **Property 8: Contact and address validators accept exactly their declared length/format ranges**
    - **Validates: Requirements 7.1, 7.2, 7.6**

  - [x] 2.11 Implement the card tokenization client
    - Create `web/src/shared/payment/tokenize-card.ts` using `fetch` (not `apiRequest`) against `${paymentApiUrl}/tokens/cards` with `Authorization: Bearer <public key>`, returning `ResultAsync<{ token }, TokenizeError>`: 422 maps to `rejected`, other non-2xx and invalid body to `unexpected`, fetch failure to `network`.
    - This is the only module that reads the card number, CVC and expiry, and the only caller of the payment host.
    - msw tests with `pub_test_fake` and `tok_test_fake`: success returns `tok_test_fake`, 422, 500, network failure, malformed body, and the request goes only to the configured payment host.
    - _Requirements: 8.2, 8.5, 8.6, 14.5, 16.6, 16.7_

  - [x] 2.12 Implement the submit thunk for the card modal
    - Add `submitCardModal(card, form)` in `checkout-thunks.ts` as a neverthrow chain. `card` is a plain `CardData` argument (number, CVC, expMonth, expYear, holder) received from `CardModal` component state; it goes only to `tokenizeCard` and is dropped when the thunk returns. It is never placed in an action payload, the Redux state, `localStorage` or a log. No reducer accepts it.
    - Chain: tokenize first, then `getAcceptanceTokens`, `getFees` and `upsertCustomer` together, then dispatch `submitSucceeded` (stores token, acceptance tokens, fees and customer id, sets step 3) and `attemptReset()` (a new Card_Token starts a new Payment_Attempt), or `submitFailed` (sets the error; carries no card data). The modal clears the CVC from its own state after the answer and keeps number and expiry for correction.
    - Provider 422 maps to `provider-rejected`; any other failure maps to a retryable error.
    - Write msw tests: success, tokenization 422, tokenization 500, acceptance tokens failing, fees failing, customer failing, `submit.status` transitions, `attemptReset` dispatched only on success, and every dispatched action payload free of the card values.
    - _Requirements: 8.1, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.10, 10.10, 16.5, 16.6, 16.10_

  - [x] 2.13 Implement the card and delivery modal
    - Create `CardBrandLogo` (loads the SVG files from `web/public/`), `FocusTrap`, `FieldError`, `CardSection`, `DeliverySection` and `CardModal` with CSS Modules.
    - Sections "Tarjeta" and "Entrega"; visible label on every input; card number grouped in 4 and `inputmode="numeric"` on number, expiry and CVC; CVC `type="password"`; brand logo inside the number field; installments 1 to 36 default 1; document type and number required; department select from the closed list.
    - Errors appear on blur, never on the first typed character; submit with an invalid field sends no request, shows every error and focuses the first invalid field.
    - Focus moves to the first field on open, stays trapped, returns to the opener on close; Esc and the close button dispatch `closeCardModal`; page scroll is blocked while open; full viewport width below 600 px with internal scroll; submit disabled with a progress indicator while the submit thunk runs; provider 422 shows "Revisa los datos de tu tarjeta" and other failures show a Spanish message with retry.
    - Keep Card_Data (number, CVC, expiry, holder) in `useState` inside `CardModal` and pass it to `submitCardModal(card, form)` on submit; nothing from the card is written to Redux. Show stored customer and delivery data when the modal is opened from "Editar" or restored, and ask again for number, expiry, CVC and holder. Wire the modal into `App.tsx` for step 2.
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 6.1, 6.4, 6.5, 6.6, 6.9, 6.10, 6.11, 6.12, 6.13, 7.7, 7.8, 7.9, 8.6, 8.7, 8.8, 8.9, 8.10, 13.8_

  - [x] 2.14 Write tests for the card and delivery modal
    - RTL + user-event + msw: open focus and trap, Esc and close return focus and set step 1, scroll lock, errors on blur only, no error on first character, invalid submit sends no request and focuses the first invalid field, valid submit reaches step 3 with `tok_test_fake`, 422 message, retry on other failures, restored data shown with card fields empty.
    - Persistence invariant: after a complete valid submission, `JSON.parse(localStorage.getItem('checkout:v1'))` has no `number`, `cvc`, `expiry`, `holder` or token key at any depth. The Redux-side invariant is covered by task 2.26.
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.7, 5.8, 6.12, 6.13, 7.8, 8.5, 8.6, 8.7, 8.9, 13.8, 16.1, 16.6, 16.9_

  - [x] 2.15 Implement the summary screen
    - Create `computeTotal(price, quantity, baseFee, deliveryFee)` and `isPayEnabled(termsChecked, personalAuthChecked)` as pure functions, then `SummaryScreen` with the front layer sliding up in 200 to 300 ms (no animation under reduced motion).
    - Show product name and quantity, subtotal, base fee, delivery fee, total (all through `formatCop`), masked card, installments and delivery address; "Editar" dispatches `openEditFromSummary`; two unchecked checkboxes with links to the acceptance permalinks; "Pagar $ X" disabled until both are checked, with a spinner while paying.
    - Show Spanish errors by `code` (insufficient stock with the available stock and a back-to-catalog button, provider error with "Intentar de nuevo" dispatching `restartAfterProviderError()`, generic errors re-enabling the button). Wire into `App.tsx` for step 3.
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 10.3, 10.7, 10.8, 10.9, 10.11_

  - [x]* 2.16 Write property test for the total
    - **Property 10: Summary total is always subtotal plus base fee plus delivery fee**
    - **Validates: Requirements 9.4**

  - [x]* 2.17 Write property test for the pay button
    - **Property 11: The pay button is enabled if and only if both checkboxes are checked**
    - **Validates: Requirements 9.8**

  - [x] 2.18 Write tests for the summary screen
    - RTL + msw: amounts and masked card shown, "Editar" returns to step 2, pay disabled until both boxes are checked, spinner while pending, no amount in the request body, insufficient stock message and button, 502 provider error then "Intentar de nuevo" goes to step 2 keeping product, quantity, Customer_Data and Delivery_Data, discards token, acceptance tokens, fees and attempt, the next submit re-tokenizes and refetches tokens and fees, and the next pay uses a new key; pressing "Pagar $ X" again after a network failure reuses the same key; reduced-motion branch.
    - _Requirements: 9.2, 9.3, 9.5, 9.6, 9.7, 9.8, 10.1, 10.3, 10.7, 10.8, 10.9, 10.10, 16.1, 16.6, 16.11_

  - [x] 2.19 Implement idempotent create with retries (WEB-01)
    - Add `payTransaction()` to `transaction-thunks.ts`. The Payment_Attempt (`{ key, body }`, one Card_Token, one Idempotency_Key) lives in `transaction.attempt`, in memory only. `payTransaction()` creates it only when `attempt` is `null` (`attemptStarted`); every later press of "Pagar $ X" for the same Card_Token reuses the stored key and body. `attemptReset` (from `submitCardModal` success, `restartAfterProviderError`, `restartAfterResult`, `clearCheckout`) is the only way to get a new key.
    - `attemptCreate` resends the same request with the same key after 1 s, at most 3 times, with an injectable `wait`, on `409 IDEMPOTENCY_KEY_IN_PROGRESS` and also on a network error, a 5xx without an Error_Envelope, or a 2xx response to `POST /transactions` whose body is invalid or unreadable JSON (`ApiError` kind `invalid-json`). Include all of these in `isUnknownOutcome`: an `invalid-json` 2xx is an unknown outcome (the server may have created the transaction), so it is retried with the SAME key after 1 s, at most 3 times, exactly like a network error. A retry never generates a new key.
    - After exhaustion: for 409 IDEMPOTENCY_KEY_IN_PROGRESS set step 4 with `pollState: 'stuck'` ("Tu pago sigue en proceso", "Consultar de nuevo"); for network, 5xx without envelope or `invalid-json` show the network message ("No pudimos conectar con el servidor. Revisa tu conexión"), keep `attempt` and re-enable "Pagar $ X"; pressing it again is the same attempt (same key and body).
    - Add `retryPendingCreate()`: when the stuck state has no transaction id, "Consultar de nuevo" resends the stored `attempt` once (a 200/201 stores the transaction and starts polling; another 409 keeps the stuck state).
    - Map `409 INSUFFICIENT_STOCK` (keep `details`), `502 PAYMENT_PROVIDER_ERROR` (`provider-error`; "Intentar de nuevo" dispatches `restartAfterProviderError`) and 400/404/413/415/422/429/500 with an Error_Envelope (`describeApiError`, button re-enabled, `attempt` kept) to typed `PayFailure` values; on 200 or 201 store the transaction id, card summary and amounts and set step 4. The body carries `productId`, `quantity`, `customerId`, delivery data, `payment`, `acceptanceToken` and `acceptPersonalAuth`, and no amount.
    - Write msw tests with an injected `wait`: success 201, idempotent replay 200, 409 then success reusing the same key, 409 three times then step 4 stuck, network error then success with the same key, 2xx with invalid or unreadable JSON body (`invalid-json`) then success reusing the same key after 1 s, `invalid-json` three retries then network message with button re-enabled and `attempt` kept, `isUnknownOutcome` true for network error, 5xx without envelope and `invalid-json`, 5xx without envelope three retries then network message with button re-enabled and `attempt` kept, second press reusing the same key and body, `retryPendingCreate` reusing the stored key, insufficient stock, 502 then `restartAfterProviderError` and next pay with a new key, 400/422/429/500 with envelope, new key only after `attemptReset`.
    - _Requirements: 10.1, 10.2, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.10, 16.5, 16.6, 16.11_

  - [x] 2.20 Implement polling
    - Add pure `nextPollOutcome(result, pollsSoFar)` and `startPolling(transactionId, signal)` to `transaction-thunks.ts` with `MAX_POLLS = 30` and `POLL_INTERVAL_MS = 2000`: a failed poll (network error, 5xx or `429`) counts as one poll and continues, 404 `TRANSACTION_NOT_FOUND` stops with the error variant, the 30th pending poll yields `stuck`, a late response after abort is ignored and the timer is cancelled.
    - Add slice actions `pollTicked` and `pollSettled`. Polling never creates a transaction.
    - Write tests with fake timers: pending then APPROVED, pending 30 times then stuck, 5xx, 429 and network failures each counted as one poll, 404 on the first poll, abort ignores late responses, a new cycle after "Consultar de nuevo" with the same id.
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9, 16.5, 16.6_

  - [x]* 2.21 Write property test for the poll-outcome reducer
    - **Property 13: The poll-outcome reducer always terminates within 30 ticks and classifies correctly**
    - Generators include `429` results alongside network errors and 5xx: each counts as one poll, continues, and never stops polling before the 30th.
    - **Validates: Requirements 11.2, 11.3, 11.4, 11.6, 11.7**

  - [x] 2.22 Implement the status screen and return to the catalog
    - Create `StatusScreen` and `Countdown`: "Procesando tu pago" while PENDING, variants for APPROVED, DECLINED, VOIDED and ERROR with the reference, the total and the masked card, Spanish messages for `statusReason` `PROVIDER_UNREACHABLE` and `AMOUNT_MISMATCH` and a generic one for any other value, "Tu pago sigue en proceso" with "Consultar de nuevo" for the stuck state (with a transaction id it starts a new Poll_Cycle; without one it calls `retryPendingCreate()`).
    - APPROVED shows a visible 10 s countdown (plain text under reduced motion) that, at 0 s or on "Volver a la tienda", dispatches `clearCheckout`, removes `checkout:v1` and sets step 1. DECLINED, VOIDED and ERROR show "Intentar de nuevo" (dispatches `restartAfterResult`, step 2) and "Volver a la tienda", and never redirect automatically.
    - Starting the polling effect on mount with an `AbortController`, aborting on unmount and resuming the stored transaction id after a reload at step 4. Product_Screen fetches `GET /products` again on arrival at step 1 so the stock reflects the result. Wire into `App.tsx` for step 4.
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.8, 11.9, 11.10, 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.8, 12.9, 13.9_

  - [x] 2.23 Write tests for the status screen and the full flow
    - RTL + msw + fake timers: pending then each final variant, countdown to the store and storage entry removed, no auto redirect on DECLINED/VOIDED/ERROR, "Intentar de nuevo" keeps product, customer and delivery and drops transaction id and token, stuck polling state and "Consultar de nuevo" (new Poll_Cycle with the same id), stuck create state without a transaction id and "Consultar de nuevo" (resends the same key once, never a new key), `statusReason` messages, unmount cancels polling, reload at step 4 resumes polling without creating a transaction.
    - One end-to-end test with msw: catalog, modal (`4242 4242 4242 4242`, `tok_test_fake`), summary, approved result, return to the catalog with refreshed stock; and the same path ending DECLINED.
    - _Requirements: 10.6, 11.3, 11.4, 11.5, 11.8, 11.9, 11.10, 12.1, 12.2, 12.4, 12.5, 12.6, 12.7, 12.8, 13.9, 16.1, 16.6_

  - [x] 2.26 Write the Redux card-data invariant test
    - RTL + msw with a real store and a recording middleware: after a complete submission (modal filled with `4242 4242 4242 4242`, a 3-digit CVC, expiry and holder, then `submitCardModal` success and arrival at step 3), the serialized `store.getState()` (`JSON.stringify`) and every dispatched action (type and payload) contain neither the card number (with or without spaces) nor the CVC. Repeat after a tokenization 422 and after a failed customer call.
    - `localStorage` is covered by task 2.14; this test covers Redux state and actions.
    - _Requirements: 8.5, 8.10, 16.10_

  - [x] 2.24 Checkpoint - branch 2 quality gate
    - Inside `web/` run `npm run lint`, `npx tsc --noEmit`, `npm test -- --coverage` (global threshold 80 for statements, branches, functions and lines; working target 90) and `npm run build`.
    - Scan `web/dist` for `data:image`, inline `<script>` and inline `<style>`.
    - From the repository root run `bash scripts/check-forbidden-words.sh`; it must report nothing.
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 16.1, 16.4, 16.8, 15.5, 15.6_

  - [ ] 2.25 MANUAL (user): ship branch 2 and run the full flow
    - Create and commit on `feat/web-checkout-flow`, push, open the pull request, wait for green CI, squash merge to `master` and approve the deploy in the `production` environment.
    - On the deployed URL, with the Sandbox: complete one approved purchase with card `4242 4242 4242 4242`, and one declined purchase with card `4111 1111 1111 1111` (any future expiry, 3-digit CVC). Check the status screen, the countdown only on the approved one, "Intentar de nuevo" on the declined one, the refreshed stock on the catalog, and that a reload on step 2 asks again for the card but keeps customer and delivery.
    - Check that `localStorage` key `checkout:v1` never contains the card number, CVC or token, and that the browser console shows zero CSP violations on all five screens.
    - Agents do none of this: no commit, push, terraform, AWS credentials or real provider keys.

- [ ] 3. Branch `feat/web-polish`: responsive, accessibility, multi-browser and README
  - [ ] 3.1 Responsive pass from 320 to 1440 px
    - Review every screen and the modal at 320, 375, 768, 1024 and 1440 px and fix overflow: grid and flexbox in the CSS Modules, fluid product images with the `width`/`height` aspect ratio preserved, long words and the masked card wrapping, modal full width below 600 px.
    - Add a Jest test that renders each step and asserts no fixed pixel width greater than 320 px is applied to the main containers, plus reduced-motion and 44 px touch-target class checks where jsdom can see them.
    - _Requirements: 15.1, 15.2, 15.7, 5.5_

  - [ ] 3.2 Accessibility pass
    - Verify and fix: visible focus on every interactive element, touch targets of at least 44 by 44 px, contrast of at least 4.5:1 in the token palette, labels and `aria-describedby` for field errors, `role="dialog"` with `aria-modal` and an accessible name on the modal, `aria-live` for the status and countdown, focus order on every step change, `alt` text on images.
    - Add RTL tests for roles, names, live regions and focus order.
    - _Requirements: 15.2, 15.3, 15.4, 3.4, 5.6, 5.7, 5.8, 6.12, 11.2_

  - [ ] 3.3 Multi-browser fixes
    - Check the CSS and the markup for differences in current Chrome, Firefox, Safari (WebKit) and mobile browsers: `inputmode` and autofill attributes, `100dvh` with a `100vh` fallback, `:focus-visible`, scroll lock on iOS, `gap` in flexbox, `color-scheme`. Set `browserslist` and keep Vite's default build target so the output stays free of inline styles and scripts.
    - Re-run the CSP dist scan after any CSS or config change.
    - _Requirements: 15.1, 15.3, 15.5, 15.6, 5.4_

  - [ ] 3.4 Write the README web section
    - Add a "Web" section to `README.md` in English: structure of `web/src`, the five screens and the step state model, persistence rules (whitelist, `checkout:v1`, 24 h expiry, step 3 restored as step 2), tokenization (browser to payment provider with the public key only), idempotency and retry behavior, polling rules, the image script (`npx tsx` or `ts-node` run by hand, 150 KB budget, committed output), CSP rules, environment variables (`VITE_API_BASE`, `VITE_PAYMENT_API_URL`, `VITE_PAYMENT_PUBLIC_KEY`, public values only), and the commands for lint, typecheck, tests with coverage and build.
    - Use the generic word `payment`; add no provider link and no real key.
    - _Requirements: 4.7, 8.2, 8.5, 10.2, 11.2, 13.2, 15.5, 16.4, 16.8_

  - [ ] 3.5 Checkpoint - branch 3 quality gate
    - Inside `web/` run `npm run lint`, `npx tsc --noEmit`, `npm test -- --coverage` (global threshold 80 for statements, branches, functions and lines) and `npm run build`.
    - Scan `web/dist` for `data:image`, inline `<script>` and inline `<style>`.
    - From the repository root run `bash scripts/check-forbidden-words.sh`; it must report nothing.
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 16.1, 16.4, 16.8, 15.5, 15.6_

  - [ ] 3.6 MANUAL (user): ship branch 3 and final check
    - Create and commit on `feat/web-polish`, push, open the pull request, wait for green CI, squash merge to `master` and approve the deploy in the `production` environment.
    - On the deployed URL: check all five screens at 320, 375, 768 and 1440 px with no horizontal scroll, keyboard-only navigation, and Chrome, Firefox and Safari; repeat one approved purchase (`4242 4242 4242 4242`) and one declined purchase (`4111 1111 1111 1111`).
    - Save the coverage screenshot for `docs/`.
    - Agents do none of this: no commit, push, terraform or AWS credentials.

## Notes

- Tasks marked with `*` are optional and can be skipped for faster MVP. Only the property tests are optional; unit and integration tests are required because the 80% coverage gate (requirement 16.1) must never be cut.
- Each task references requirements by number for traceability.
- Checkpoints ensure incremental validation at the end of each branch.
- Property tests validate universal correctness properties from the design; unit tests validate examples and edge cases.
- The backlog had no entry for the product images, so task 1.17 removes only `WEB-01` and `CSP-01`.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3", "1.5", "1.12", "1.17"] },
    { "id": 1, "tasks": ["1.4", "1.6", "1.7", "1.8", "1.13"] },
    { "id": 2, "tasks": ["1.9"] },
    { "id": 3, "tasks": ["1.10", "1.11", "1.14"] },
    { "id": 4, "tasks": ["1.15", "1.16"] },
    { "id": 5, "tasks": ["1.18"] },
    { "id": 6, "tasks": ["1.19"] },
    { "id": 7, "tasks": ["2.1", "2.4", "2.8", "2.11"] },
    { "id": 8, "tasks": ["2.2", "2.3", "2.5", "2.6", "2.7", "2.9", "2.10", "2.12", "2.19"] },
    { "id": 9, "tasks": ["2.13", "2.20"] },
    { "id": 10, "tasks": ["2.14", "2.15", "2.21"] },
    { "id": 11, "tasks": ["2.16", "2.17", "2.18", "2.22"] },
    { "id": 12, "tasks": ["2.23", "2.26"] },
    { "id": 13, "tasks": ["2.24"] },
    { "id": 14, "tasks": ["2.25"] },
    { "id": 15, "tasks": ["3.1", "3.4"] },
    { "id": 16, "tasks": ["3.2"] },
    { "id": 17, "tasks": ["3.3"] },
    { "id": 18, "tasks": ["3.5"] },
    { "id": 19, "tasks": ["3.6"] }
  ]
}
```
