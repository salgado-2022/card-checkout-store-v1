# Card Checkout Store

A single-product card checkout store for Colombia. Prices and payments use COP, integer cents everywhere. Card payments run against a payment provider sandbox. This is a technical assessment project, not a production store.

Live environment: https://<distribution-domain> (added after the first deployment)

## Deployment

The deployment guide, with the one-time setup, the deploy variables and the verification steps, is in [docs/deployment.md](docs/deployment.md).

After CI passes on `master`, GitHub Actions runs the `deploy` workflow. It plans the infrastructure, then applies it and deploys the API and the web app to AWS (`us-east-2`). The `apply`, `deploy-api` and `deploy-web` jobs wait for a manual approval in the `production` environment, so no change reaches AWS without a reviewer.

## API documentation

- Docs site (endpoint list and Swagger UI): `https://<distribution-domain>/docs/`
- OpenAPI document: [docs/openapi.json](docs/openapi.json), also served at `https://<distribution-domain>/docs/openapi.json`
- Postman collection: [docs/postman/payments-api.postman_collection.json](docs/postman/payments-api.postman_collection.json)
- Written contract (endpoints, error codes, content-type and rate limit rules): [.kiro/steering/api-contract.md](.kiro/steering/api-contract.md)

## Rate limit

The API allows 60 requests per client IP in a sliding 60 second window, for every route under `/api/v1` except `GET /api/v1/health`. A request over the limit gets 429 `TOO_MANY_REQUESTS`, and rejected requests do not extend the block.

- The client IP comes from the `CloudFront-Viewer-Address` header. When that header is missing, the API uses the socket address (the CloudFront edge address).
- Counters live in memory in each Lambda execution environment. Several containers keep separate counters, so the limit is never stricter than 60 per minute.
- Users behind the same NAT or public address share one quota.
- A checkout that polls `GET /api/v1/transactions/:id` every 2 seconds for 60 seconds uses about 35 to 45 requests per minute, inside the limit.

## Cost

The stack uses only AWS services in the always-free tier: Lambda, DynamoDB provisioned capacity, CloudFront, S3, SSM Parameter Store and CloudWatch Logs with 7-day retention. A 1 USD AWS Budgets alarm emails the address in `BUDGET_NOTIFICATION_EMAIL` when actual spend reaches 80% of the limit and when forecast spend reaches 100%.

## Scope

- Product catalog with one product per transaction, quantity 1 to min(stock, 5).
- Card checkout with VISA and MasterCard, 1 to 36 installments.
- Customer and delivery capture, base fee and delivery fee computed by the backend.
- Card data is tokenized in the browser with the payment provider public key. The backend receives only the token, the brand and the last four digits.
- Final status by polling the payment provider, with a webhook as backup.

## Repository layout

```text
api/        NestJS backend (hexagonal: domain, application, infrastructure)
web/        React 18 SPA built with Vite
infra/      Terraform for AWS (us-east-2)
docs/       Architecture notes, Postman collection, coverage reports
scripts/    Repository scripts (forbidden-words check)
.github/    Pull request template and GitHub Actions workflows
.kiro/      Specs and steering files
```

## Requirements

- Node.js 22 LTS (see `api/.nvmrc`).
- npm.

## Commands

Run these commands inside `api/` or `web/`.

| Command | Purpose |
|---|---|
| `npm run lint` | ESLint (flat config) with typescript-eslint and Prettier |
| `npx tsc --noEmit` | Type check with `strict: true` |
| `npm test -- --coverage` | Jest tests with the 80% coverage threshold |
| `npm run build` | Production build |

Before each commit, run the forbidden-words check from the repository root:

```bash
bash scripts/check-forbidden-words.sh
```

## Environment variables

Copy `.env.example` to `.env` and fill in the values. The file lists variable names only. Payment secrets never live in the repository.

## Web

The web app is a React 18 single-page app built with Vite (used as bundler only), Redux Toolkit (slices and thunks) and CSS Modules. The UI text is in Spanish. Code, comments and docs are in English.

### Source layout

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

### Screens and step state

The store keeps one `step` value. Step 1 is the product screen and step 2 is the card and delivery modal over it. Step 3 is the summary screen, and step 4 is the status screen. After the customer leaves the status screen, the app returns to the product screen (step 1) and refetches the catalog so stock is current.

| Step | Screen | Behavior |
|---|---|---|
| 1 | Product | Catalog and detail. Quantity from 1 to `min(stock, 5)`. "Comprar" sets step 2. Sold-out products cannot be selected. |
| 2 | Card and delivery modal | Sections "Tarjeta" and "Entrega". Focus moves to the first field. Esc or the close button closes the modal. |
| 3 | Summary | Shows product, subtotal, base fee, delivery fee, total, masked card, installments and address. "Pagar" stays disabled until both terms are checked. |
| 4 | Status | Polls the transaction until a final status. Shows the approved, declined or error variant. |

### Browser persistence

- One `localStorage` entry, key `checkout:v1`, with `version: 1`.
- The whitelist holds only: `step`, `productId`, `quantity`, the customer draft, the delivery draft, the card summary (brand and last four digits), `transactionId` and `savedAt`.
- Never stored: card number, expiry, CVC, card token, acceptance tokens, fees, customer id, installments or the payment attempt.
- The entry is schema-validated on load. Invalid data is discarded.
- The entry expires 24 hours after `savedAt`.
- Restore rules: step 1 stays 1. Step 2 stays 2 and the modal opens again. Step 3 restores as step 2, so the card is asked again. Step 4 resumes polling for `transactionId` and never creates a new transaction.

### Tokenization

The browser sends the card number, CVC, expiry and holder directly to the payment provider API (`VITE_PAYMENT_API_URL`), with the public key (`VITE_PAYMENT_PUBLIC_KEY`) as the bearer token. The provider returns a card token. The web app then sends only that token, the brand and the last four digits to our API. The backend never receives the card number, expiry or CVC. Card data is not written to the URL, to logs or to storage. Tokenization errors carry only an error kind, never the request body or the provider response.

### Transaction requests, retries and polling

- `POST /transactions` sends one `Idempotency-Key` per payment attempt. The key and the request body are kept in memory only, never in persistence.
- Retry rules: the same key and the same body are resent after 1 second, at most 3 retries. The retry triggers are:
  - `409 IDEMPOTENCY_KEY_IN_PROGRESS`.
  - Unknown outcome: a network error, a 5xx response without an error envelope, or a 2xx response that is not valid JSON.
- A 5xx response with an error envelope (for example `500 INTERNAL_ERROR` or `502 PAYMENT_PROVIDER_ERROR`) is a definite answer and is not retried.
- When the retries run out on `409 IDEMPOTENCY_KEY_IN_PROGRESS`, the status screen shows a stuck state. The customer can resend the same attempt, with the same key and body.
- Polling: `GET /transactions/:id` is sent at once, then every 2 seconds, for at most 30 polls (about one minute). Polling never creates a transaction. After 30 polls the screen shows "Tu pago sigue en proceso" and "Consultar de nuevo".
- Timeout: each `apiRequest` call and each tokenization request aborts after 15 seconds (`REQUEST_TIMEOUT_MS` in `web/src/shared/api/request-signal.ts`). A timeout maps to the `network` error kind, the same as any other failure before a response. A caller's `AbortSignal` is combined with the timeout.

### Configuration

Vite reads its environment from `web/` (the Vite root, with no custom `envDir`). Put the local values in `web/.env`, which is git-ignored. The root `.env.example` lists the names. Vite ignores the root `.env` for the web app.

| Variable | Value |
|---|---|
| `VITE_API_BASE` | API base path. Blank or missing falls back to `/api/v1`. |
| `VITE_PAYMENT_API_URL` | Payment provider API origin. Must be an absolute `https` URL. A blank value counts as missing. Missing or non-`https` values fail closed at startup. |
| `VITE_PAYMENT_PUBLIC_KEY` | Payment provider public key. Public values only. A blank value counts as missing and fails closed at startup. |

Only `VITE_*` variables reach the bundle. Never add a private key or any secret to a `VITE_*` variable.

### Content Security Policy

Production sends this policy from CloudFront:

```text
default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self' <payment API origin>
```

Rules that keep the build compatible:

- No inline `<style>` or `<script>`. Use CSS Modules or plain CSS files. The React `style` prop is allowed.
- No `data:` URIs. `web/vite.config.ts` sets `build.assetsInlineLimit: 0`, so Vite never inlines assets.
- Icons and logos are files under `web/public/` or SVG components.
- Fonts are the system stack or self-hosted.
- CI builds the app and runs `web/src/tooling/bundle.test.ts` against `web/dist`. The test fails on any `data:image`, inline `<script>` or inline `<style>`.

### Product images

`npm run images` (run inside `web/`, Node 22 as in `web/.nvmrc`; the script runs the `.ts` file directly, which needs Node 22.18 or later) regenerates the four product images by hand. The script is not part of `build`, `test` or CI.

- It writes an SVG drawing per SKU to `web/scripts/source-images/` and converts it with `sharp` to `web/public/images/<sku>.webp` (800 × 800 px, WebP quality 80).
- It prints the width, height and size of each file.
- It exits with status 1 and names any file of 150,000 bytes or more. That is the image budget.
- The generated WebP files are committed. Run the script again only when a drawing changes.

### Commands

Run these inside `web/`.

| Command | Purpose |
|---|---|
| `npm run lint` | ESLint (flat config) with typescript-eslint and Prettier |
| `npx tsc --noEmit` | Type check with `strict: true` |
| `npm test -- --coverage` | Jest tests with the 80% global coverage threshold |
| `npm run build` | Type check, then Vite production build into `web/dist` |
| `npm run images` | Regenerates the product images (manual only) |
