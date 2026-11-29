# Web app

Technical notes for `web/`. The project overview is in the [README](../README.md).

The web app is a React 18 single-page app built with Vite (used as bundler only), Redux Toolkit (slices and thunks) and CSS Modules. The UI text is in Spanish. Code, comments and docs are in English.

## Source layout

```text
web/src/
  app/                   store, config loading, App step switch, persistence middleware
    persistence/        snapshot whitelist, storage schema, restore rules (key checkout:v1)
  features/product/     catalog and detail screen: slice, thunks, components
  features/checkout/    card and delivery modal, summary screen, validators (Luhn, brand, expiry, contact, address)
  features/transaction/ create-transaction thunks, status polling, status screen, countdown
  shared/api/           apiRequest, endpoint functions, error messages, idempotency keys, env reader
  shared/payment/       card tokenization with the payment public key
  shared/styles/        design tokens and base CSS
web/public/             static files served as-is: images/, icons/, favicon.svg
web/scripts/            image generator and its SVG source drawings
```

## Screens and step state

The store keeps one `step` value. Step 1 is the product screen and step 2 is the card and delivery modal over it. Step 3 is the summary screen, and step 4 is the status screen. After the customer leaves the status screen, the app returns to the product screen (step 1) and refetches the catalog so stock is current.

| Step | Screen | Behavior |
|---|---|---|
| 1 | Product | Catalog and detail. Quantity from 1 to `min(stock, 5)`. "Comprar" sets step 2. Sold-out products cannot be selected. |
| 2 | Card and delivery modal | Sections "Tarjeta" and "Entrega". Focus moves to the first field. Esc or the close button closes the modal. |
| 3 | Summary | Shows product, subtotal, base fee, delivery fee, total, masked card, installments and address. "Pagar" stays disabled until both terms are checked. |
| 4 | Status | Polls the transaction until a final status. Shows the approved, declined or error variant. |

## Browser persistence

- One `localStorage` entry, key `checkout:v1`, with `version: 1`.
- The whitelist holds only: `step`, `productId`, `quantity`, the customer draft, the delivery draft, the card summary (brand and last four digits), `transactionId` and `savedAt`.
- Never stored: card number, expiry, CVC, card token, acceptance tokens, fees, customer id, installments or the payment attempt.
- The entry is schema-validated on load. Invalid data is discarded.
- The entry expires 24 hours after `savedAt`.
- Restore rules: step 1 stays 1. Step 2 stays 2 and the modal opens again. Step 3 restores as step 2, so the card is asked again. Step 4 resumes polling for `transactionId` and never creates a new transaction.

## Tokenization

The browser sends the card number, CVC, expiry and holder directly to the payment provider API (`VITE_PAYMENT_API_URL`), with the public key (`VITE_PAYMENT_PUBLIC_KEY`) as the bearer token. The provider returns a card token. The web app then sends only that token, the brand and the last four digits to our API. The backend never receives the card number, expiry or CVC. Card data is not written to the URL, to logs or to storage. Tokenization errors carry only an error kind, never the request body or the provider response.

## Transaction requests, retries and polling

- `POST /transactions` sends one `Idempotency-Key` per payment attempt. The key and the request body are kept in memory only, never in persistence.
- Retry rules: the same key and the same body are resent after 1 second, at most 3 retries. The retry triggers are:
  - `409 IDEMPOTENCY_KEY_IN_PROGRESS`.
  - Unknown outcome: a network error, a 5xx response without an error envelope, or a 2xx response that is not valid JSON.
- A 5xx response with an error envelope (for example `500 INTERNAL_ERROR` or `502 PAYMENT_PROVIDER_ERROR`) is a definite answer and is not retried.
- When the retries run out on `409 IDEMPOTENCY_KEY_IN_PROGRESS`, the status screen shows a stuck state. The customer can resend the same attempt, with the same key and body.
- Polling: `GET /transactions/:id` is sent at once, then every 2 seconds, for at most 30 polls (about one minute). Polling never creates a transaction. After 30 polls the screen shows "Tu pago sigue en proceso" and "Consultar de nuevo".
- Timeout: each `apiRequest` call and each tokenization request aborts after 15 seconds (`REQUEST_TIMEOUT_MS` in `web/src/shared/api/request-signal.ts`). A timeout maps to the `network` error kind, the same as any other failure before a response. A caller's `AbortSignal` is combined with the timeout.

## Configuration

Vite reads its environment from `web/` (the Vite root, with no custom `envDir`). Put the local values in `web/.env`, which is git-ignored. The root `.env.example` lists the names. Vite ignores the root `.env` for the web app.

| Variable | Value |
|---|---|
| `VITE_API_BASE` | API base path. Blank or missing falls back to `/api/v1`. |
| `VITE_PAYMENT_API_URL` | Payment provider API base URL. Must be an absolute `https` URL without credentials, query or fragment; trailing slashes are dropped. A blank value counts as missing. Missing or invalid values fail closed at startup. |
| `VITE_PAYMENT_PUBLIC_KEY` | Payment provider public key. Public values only. A blank value counts as missing and fails closed at startup. |

Only `VITE_*` variables reach the bundle. Never add a private key or any secret to a `VITE_*` variable.

## Content Security Policy

Production sends this policy from CloudFront:

```text
default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self' <payment API origin>
```

Rules that keep the build compatible:

- No inline `<style>` or `<script>`. Use CSS Modules or plain CSS files. The React `style` prop is allowed.
- No `data:` URIs. `web/vite.config.ts` sets `build.assetsInlineLimit: 0`, so Vite never inlines assets.
- Icons and logos are files under `web/public/` or SVG components.
- Fonts are the system stack or self-hosted.
- CI builds the app and runs `web/src/tooling/bundle.test.ts` against `web/dist`. The test fails on any `data:` URI, inline `<script>` or `<style>`, `style=` attribute, inline event handler, `javascript:` URL, or active or external content in an SVG.

## Product images

`npm run images` (run inside `web/`, Node 22 as in `web/.nvmrc`; the script runs the `.ts` file directly, which needs Node 22.18 or later) regenerates the four product images by hand. The script is not part of `build`, `test` or CI.

- It writes an SVG drawing per SKU to `web/scripts/source-images/` and converts it with `sharp` to `web/public/images/<sku>.webp` (800 × 800 px, WebP quality 80).
- It prints the width, height and size of each file.
- It exits with status 1 and names any file of 150,000 bytes or more. That is the image budget.
- The generated WebP files are committed. Run the script again only when a drawing changes.

## Commands

Run these inside `web/`.

| Command | Purpose |
|---|---|
| `npm run lint` | ESLint (flat config) with typescript-eslint and Prettier |
| `npx tsc --noEmit` | Type check with `strict: true` |
| `npm test -- --coverage` | Jest tests with the 80% global coverage threshold |
| `npm run build` | Type check, then Vite production build into `web/dist` |
| `npm run images` | Regenerates the product images (manual only) |
