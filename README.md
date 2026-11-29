# Card Checkout Store

A single-page store where a customer picks a product, pays with a credit card and gets the result in real time. It is built for Colombia (COP, integer cents everywhere) and runs end to end against a **payment provider sandbox**. Technical assessment project.

| | |
|---|---|
| **Store (live)** | https://dfpcn2xoevh6g.cloudfront.net |
| **API health** | https://dfpcn2xoevh6g.cloudfront.net/api/v1/health |
| **API docs (Swagger UI)** | https://dfpcn2xoevh6g.cloudfront.net/docs/ |
| **OpenAPI document** | [docs/openapi.json](docs/openapi.json) |
| **Postman collection** | [docs/postman/payments-api.postman_collection.json](docs/postman/payments-api.postman_collection.json) |

Sandbox test cards: `4242 4242 4242 4242` is approved and `4111 1111 1111 1111` is declined. Use any future expiry (for example `12/29`) and any 3-digit CVC.

![The checkout on a phone: catalog, detail, card and delivery modal, summary and approved status](docs/screenshots/mobile-flow.webp)

<details>
<summary>Desktop screenshots</summary>

![Catalog](docs/screenshots/desktop-catalog.webp)
![Card and delivery modal](docs/screenshots/desktop-modal.webp)
![Summary backdrop](docs/screenshots/desktop-summary.webp)
![Approved status](docs/screenshots/desktop-status.webp)

</details>

## Contents

1. [Highlights](#highlights)
2. [Architecture](#architecture)
3. [Payment flow](#payment-flow)
4. [Key decisions](#key-decisions)
5. [API](#api)
6. [Data model](#data-model)
7. [Security](#security)
8. [Tests and coverage](#tests-and-coverage)
9. [Deployed evidence](#deployed-evidence)
10. [CI/CD and infrastructure](#cicd-and-infrastructure)
11. [Running locally](#running-locally)
12. [Known limitations and next steps](#known-limitations-and-next-steps)
13. [Repository layout](#repository-layout)

## Highlights

- **Five screens**: catalog and detail, card and delivery modal, summary (Material backdrop), status with polling, and back to the catalog with the updated stock. Mobile first, verified from 320 to 1440 px and on iOS Safari.
- **Card data never reaches our backend.** The browser tokenizes the card directly with the provider using the public key; the API only receives the token, the brand and the last four digits.
- **No double charge.** Every `POST /transactions` carries an `Idempotency-Key`; retries reuse it, a reused key with a different body is rejected, and a transaction is stored as PENDING before the provider is called.
- **Atomic finalization.** Stock decrement, delivery assignment and transaction status change happen in one DynamoDB `TransactWriteItems`, guarded by conditions, so stock never goes negative and a transaction is never finalized twice.
- **Hexagonal backend with Railway Oriented Programming**: domain and application layers have no framework imports (enforced by dependency-cruiser), and every use case returns a `neverthrow` `Result`.
- **Tested**: about 2,700 Jest tests, including property-based tests with `fast-check`. Coverage is about 99% on the API and 98% on the web app.
- **Secure by default**: Mozilla Observatory **A+ (115/100)**, strict CSP, HSTS, origin guard, rate limit, secrets only in SSM, keyless CI/CD with GitHub OIDC.
- **Zero cost**: only AWS always-free services, with a 1 USD budget alarm.

## Architecture

```mermaid
flowchart LR
  U[Browser<br/>React SPA] -- HTTPS --> CF[CloudFront<br/>security headers, CSP]
  U -- card data + public key --> P[(Payment provider<br/>sandbox)]
  CF -- "/*" --> S3[(S3 private bucket<br/>web app, images, /docs)]
  CF -- "/api/*<br/>+ X-Origin-Verify" --> L[Lambda Function URL<br/>NestJS API]
  L --> D[(DynamoDB<br/>5 tables)]
  L --> SSM[(SSM Parameter Store<br/>secrets)]
  L -- private key, signature --> P
```

| Layer | Technology |
|---|---|
| Web | React 18, Redux Toolkit, TypeScript strict, Vite, CSS Modules |
| API | NestJS 11 on Node.js 22, `neverthrow`, `class-validator`, `zod` |
| Data | DynamoDB with provisioned capacity (12 RCU / 12 WCU in total) |
| Hosting | CloudFront + private S3 (OAC) for the web, Lambda Function URL for the API, both under one domain |
| Infrastructure as code | Terraform 1.15 (remote state in S3 with native locking), region `us-east-2` |
| CI/CD | GitHub Actions with OIDC (no AWS keys stored), manual approval in the `production` environment |

### Backend layers (hexagonal)

```text
api/src/
  domain/          entities, Money, amounts, status transitions, amount check (no framework imports)
  application/
    ports/         ProductRepository, TransactionRepository, IdempotencyRepository, PaymentGateway, Clock, ...
    use-cases/     CreateTransaction, SyncTransactionStatus, FinalizeTransaction, UpsertCustomer, ...
  infrastructure/
    http/          NestJS controllers, DTOs, error catalog, middleware, rate limit
    persistence/   DynamoDB adapters (AWS SDK v3)
    payment/       payment gateway adapter, integrity signature, call policy (timeouts and retries)
    config/        validated environment, cached SSM reader
```

Controllers only validate DTOs and map a `Result` to HTTP. dependency-cruiser fails CI if `domain/` or `application/` import NestJS, the AWS SDK or infrastructure code.

The web app follows feature folders (`product`, `checkout`, `transaction`) with Redux slices and thunks that also return `Result` values. Details are in [docs/web.md](docs/web.md).

## Payment flow

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant A as API (Lambda)
  participant DB as DynamoDB
  participant P as Payment provider
  B->>P: tokenize card (public key)
  P-->>B: card token
  B->>A: GET /acceptance-tokens, GET /fees, POST /customers
  B->>A: POST /transactions + Idempotency-Key
  A->>DB: lock key, store delivery and transaction as PENDING
  A->>P: create charge (private key, integrity signature)
  P-->>A: PENDING
  A-->>B: 201 PENDING
  loop every 2 s, at most 30 times
    B->>A: GET /transactions/:id
    A->>P: status (or lookup by reference)
    P-->>A: APPROVED / DECLINED
    A->>DB: TransactWriteItems (status, delivery, stock)
    A-->>B: current status
  end
```

1. The customer enters card and delivery data. The browser tokenizes the card with the provider; only the token, brand and last four digits continue.
2. The summary shows the subtotal, base fee (3,000 COP), delivery fee (8,000 COP) and total. Amounts are always recomputed by the backend.
3. `POST /transactions` stores a PENDING transaction and a PENDING delivery, then charges the provider with a signed request.
4. The status screen polls `GET /transactions/:id`. The API asks the provider (at most once per second per transaction) and finalizes when the status is final.
5. On APPROVED the stock goes down and the delivery is assigned; on DECLINED, VOIDED or ERROR the delivery is cancelled and the stock stays the same.

## Key decisions

| Decision | Why |
|---|---|
| Integer cents everywhere, backend computes every amount | No floating point errors; a client cannot change the price. A body with an amount property is rejected with 400. |
| Card tokenized in the browser | Card number, CVC and expiry never touch our servers, logs or storage (smaller PCI scope). On the web they live only in component state, never in Redux. |
| Store PENDING before charging | Every attempt is traceable even if the provider call fails. |
| Idempotency key per payment attempt | Same key and body replays the stored response (200); same key with another body is 422; a concurrent duplicate is 409. The web app retries network errors with the same key, so an unknown outcome never becomes a second charge. |
| Timeout or 5xx from the provider answers 201 PENDING, not 502 | The charge may exist. `GET /transactions/:id` reconciles later by reference; if the provider has no record after 60 s, the transaction becomes ERROR (`PROVIDER_UNREACHABLE`). |
| Amount check before every finalization | If the provider reports a different amount, currency or reference, the transaction is closed as ERROR (`AMOUNT_MISMATCH`) and an alert is logged. |
| Polling as the primary path, no webhook in this version | The customer is already on the status screen. Polling needs no dashboard configuration. See [limitations](#known-limitations-and-next-steps) for the webhook design. |
| One product per transaction, catalog seeded by Terraform | Matches the scope. The seed uses `ignore_changes`, so a deploy never resets stock. |
| Browser persistence with a whitelist | A refresh resumes the checkout (`checkout:v1`, 24 h). Card data, tokens and the idempotency key are never persisted. Step 4 resumes polling and never creates a new transaction. |
| Navigation by Redux step, no router | One source of truth for the persisted step; the modal and the summary are layers over the store, not pages. |

## API

Base path `/api/v1`, JSON, camelCase, integer cents, ULID ids. The full contract with every status code is in the [OpenAPI document](docs/openapi.json) and the [Swagger UI](https://dfpcn2xoevh6g.cloudfront.net/docs/).

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Liveness |
| GET | `/products`, `/products/:id` | Catalog with stock |
| GET | `/fees` | Base fee and delivery fee |
| GET | `/acceptance-tokens` | Provider terms and personal data tokens with their links |
| POST | `/customers` | Upsert by email (201 created, 200 updated) |
| GET | `/customers/:id` | Customer |
| POST | `/transactions` | Create and charge (requires `Idempotency-Key`) |
| GET | `/transactions/:id` | Status; syncs with the provider while PENDING |
| GET | `/deliveries/:id` | Delivery status |

Every error uses one envelope, with a fixed message per code that never echoes request data:

```json
{ "statusCode": 409, "code": "INSUFFICIENT_STOCK", "message": "...", "details": [] }
```

Rate limit: 60 requests per minute per client IP for every route except `/health` (429 `TOO_MANY_REQUESTS`). The client IP comes from the `CloudFront-Viewer-Address` header set by CloudFront, so a spoofed header from the client has no effect.

## Data model

| Table | Key | Index | Notes |
|---|---|---|---|
| products | `id` | — | Seeded by Terraform; `stock` changes only inside finalization |
| customers | `id` | `email` | Upsert by normalized email |
| transactions | `id` | `reference` | Amount snapshot, status, provider id; never card data |
| deliveries | `id` | — | PENDING → ASSIGNED, BACKORDER or CANCELLED |
| idempotency-keys | `key` | — | Request hash, state, stored response; TTL 24 h |

## Security

- **Headers** (CloudFront response headers policy): HSTS, a strict Content-Security-Policy (`default-src 'self'`, no inline scripts or styles, `connect-src` limited to our origin and the provider), `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`. Mozilla Observatory: **A+, 115/100**.
- **CSP-safe build**: CI scans `web/dist` for `data:` URIs, inline scripts and styles, inline event handlers, `javascript:` URLs and active SVG content.
- **Origin guard**: the Lambda answers 403 unless the request carries the secret `X-Origin-Verify` header that only CloudFront adds. The secret lives in SSM and is compared in constant time.
- **Secrets**: the provider private key, integrity secret and events secret exist only in SSM SecureString and are read at cold start. They never appear in the repository, logs, errors or responses. Only the public key reaches the browser.
- **Payments**: signed requests, idempotency, amount check, atomic and conditional finalization.
- **Input validation**: whitelisted DTOs (unknown properties rejected, including prototype keys at any depth), `Content-Type` check (415), body size limit (413), fixed error messages, no stack traces.
- **Logs**: structured JSON with request id; emails, documents and long digit runs are masked.
- **Supply chain and CI**: actions pinned by SHA, gitleaks over the full history, a forbidden-words check, keyless deploys with OIDC scoped to this repository's `master` branch and `production` environment, Lambda permissions boundary.

Accepted risk: `GET /customers/:id` and `GET /deliveries/:id` return personal data to anyone who knows the id. Ids are ULIDs with 80 random bits, there is no listing endpoint and requests are rate limited. A production system would add authentication or a signed, short-lived access token per order.

## Tests and coverage

| Project | Tests | Statements | Branches | Functions | Lines |
|---|---|---|---|---|---|
| API (`api/`) | 1,870 | 99.93% | 96.11% | 100% | 99.93% |
| Web (`web/`) | 809 | 98.84% | 98.00% | 99.07% | 99.58% |

CI fails if any metric drops below 80% in either project.

![API coverage](docs/evidence/api-coverage.png)
![Web coverage](docs/evidence/web-coverage.png)

What is tested:

- **Domain**: amounts, money, status transitions, amount check (property-based with `fast-check`).
- **Use cases**: every `Ok` and `Err` branch with in-memory fake ports and a fake clock (idempotency, stale records, reconciliation window, finalization races).
- **Adapters**: DynamoDB with `aws-sdk-client-mock`, provider calls with `nock` (signature vectors, timeouts, retries, response mapping).
- **HTTP**: `supertest` on the Nest app (validation, error envelope, rate limit, content type, origin guard).
- **Web**: React Testing Library, `user-event` and `msw`, including full approved and declined checkouts, refresh recovery and a test that the card number and CVC never reach Redux, actions or `localStorage`.
- **Infrastructure**: static checks on the Terraform files and workflows (IAM scope, headers, no destroy, seed items).

## Deployed evidence

Checks run against the live environment:

| Check | Result |
|---|---|
| Approved purchase through the API (card 4242) | `ORD-01M8EVF3ZBQ33CXTG1V2NVWC5J`: 201 PENDING, replay with the same key 200 with the same id, same key with another body 422, later `GET` reconciled to APPROVED, stock 5 → 4, delivery ASSIGNED |
| Approved purchase through the web (card 4242) | `ORD-01M8JFQ1QFW8VGC1QTMWFE66PP`: total 56,000 COP, APPROVED, countdown back to the store, stock 10 → 9 |
| Declined purchase through the web (card 4111) | `ORD-01M8JNTKXV8A2MY2RMY7E5646X`: DECLINED, "Intentar de nuevo" and "Volver a la tienda", stock unchanged |
| Rate limit with a spoofed `CloudFront-Viewer-Address` | 60 × 200, then 429 |
| Security headers | Observatory A+ (115/100) |

More platform checks are in [docs/evidence/platform-foundation.md](docs/evidence/platform-foundation.md).

## CI/CD and infrastructure

- **`ci.yml`** (every pull request and push): lint, type check, dependency rules, Jest with coverage thresholds and the build for `api/` and `web/`, the OpenAPI drift check, the CSP scan of `web/dist`, gitleaks and the forbidden-words check.
- **`deploy.yml`** (after `ci` passes on `master`): Terraform plan, then apply, API deploy, web and docs deploy and a smoke test. Every job that changes AWS waits for approval in the `production` environment. AWS access uses GitHub OIDC; no keys are stored.
- **Terraform**: `infra/bootstrap/` (state bucket, deploy role, Lambda permissions boundary; applied by hand once) and `infra/` (everything else, applied only by the pipeline).
- **Cost**: Lambda, DynamoDB provisioned capacity, CloudFront, S3, SSM Standard parameters and CloudWatch Logs with 7-day retention, all inside the always-free tier. A 1 USD AWS Budgets alarm emails the owner.

The step-by-step setup and the deploy variables are in [docs/deployment.md](docs/deployment.md).

## Running locally

Requirements: Node.js 22 (`.nvmrc`) and npm.

```bash
# API: lint, types, tests with coverage, Lambda bundle
cd api && npm ci && npm run lint && npx tsc --noEmit && npm test -- --coverage && npm run build

# Web: lint, types, tests with coverage, production build
cd web && npm ci && npm run lint && npx tsc --noEmit && npm test -- --coverage && npm run build
```

To run the web app against the deployed API:

```bash
cd web
cp ../.env.example .env        # set VITE_PAYMENT_API_URL and VITE_PAYMENT_PUBLIC_KEY (public values only)
DEV_API_PROXY=https://dfpcn2xoevh6g.cloudfront.net npm run dev
```

The API runs on Lambda and needs the DynamoDB tables and SSM parameters created by the deployment, so it is exercised locally through its tests. Before each commit, run `bash scripts/check-forbidden-words.sh` from the repository root.

## Known limitations and next steps

- **Webhook**: not implemented in this version; polling covers the customer on the status screen. If the customer closes the tab, the transaction stays PENDING until someone queries it. Next step: `POST /api/v1/webhooks/payments` that verifies the event checksum with the events secret in constant time and applies the status through the same finalization use case (the specification is ready in `.kiro/specs/payments-api`).
- **Authentication**: there are no customer accounts, so customer and delivery reads rely on unguessable ids (see [Security](#security)).
- **Rate limit** counters live in each Lambda instance; a shared store (for example DynamoDB or a WAF rate rule) would make the limit global.
- **Customer upsert race**: two requests with the same email within milliseconds may create two customers, because the email index is eventually consistent.
- **Browser back button** leaves the app instead of going back one step; a router synchronized with the persisted step would fix it.
- **End-to-end browser tests** (Playwright) were left out; the full flow is covered by integration tests with `msw` and was verified by hand on the deployed environment.
- Single product per transaction, no cart, coupons, taxes, refunds or admin panel, by scope.

## Repository layout

```text
api/        NestJS backend (hexagonal)
web/        React SPA (Vite, Redux Toolkit)
infra/      Terraform for AWS (bootstrap/ and the main stack)
docs/       Deployment guide, web notes, OpenAPI, Postman, evidence, coverage
scripts/    Repository scripts (forbidden-words check, smoke test)
.github/    Workflows and pull request template
.kiro/      Specifications (requirements, design, tasks) and steering rules used to build the project
```
