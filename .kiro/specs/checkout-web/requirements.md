# Requirements Document

## Introduction

This spec covers the React single-page application in `web/` that implements the five-screen card checkout: product catalog and detail (HU-01, HU-02), the card and delivery modal with card tokenization (HU-03 to HU-06), the summary and pay step (HU-07, HU-08), the final status with polling and the return to the store (HU-14, HU-15) and the progress persistence (HU-16).

The platform foundation (Vite, Redux store skeleton, `apiRequest` client, Jest, ESLint, CI) and the payments API under `/api/v1` already exist and are not redone. The web app consumes the API contract in `.kiro/steering/api-contract.md` and the card tokenization flow in `.kiro/steering/payment-gateway.md`.

Decisions fixed for this spec (do not reopen):
- **Navigation by state only.** The current screen is a Redux `step` value (1 to 4). The app has no router, and the browser URL stays `/` on every screen.
- **Persistence mapping.** The persisted step maps 1 to 1, 2 to 2, 3 to 2 and 4 to 4. A reload on step 3 opens the card and delivery modal (step 2) with the stored customer and delivery data.
- **Countdown only on APPROVED.** The visible 10 s countdown to the store runs only when the final status is APPROVED. DECLINED, VOIDED and ERROR show the buttons "Intentar de nuevo" and "Volver a la tienda" and never redirect automatically.
- **Product images.** Images are produced by `web/scripts/generate-images.ts` with `sharp` (devDependency), run by hand, and the resulting WebP files are committed.
- **Property-based tests.** `fast-check` is a devDependency of `web/` and is used for the pure validators and formatters.
- **Bundle test marker.** The `APP_MARKER` constant of `web/src/tooling/bundle.test.ts` is kept or updated to text that the real screen 1 renders, so the bundle scan still proves it reads application code.
- **Language.** User-facing text is in Spanish. Code, identifiers, comments and commits are in English. The web app translates API error codes into Spanish by `code`.
- **Money.** Amounts are integer cents. The web app only displays amounts computed by the API and never sends an amount.

The words "payment provider" and the generic term `payment` are used everywhere. The provider's company name and documentation links do not appear in this spec or in anything it produces.

## Glossary

- **Web_App**: The React SPA in `web/`, built with Vite and Redux Toolkit.
- **API**: The NestJS backend served under `/api/v1`, reached through the Api_Client.
- **Api_Client**: The `apiRequest` function in `web/src/shared/api/client.ts`, which returns a neverthrow `ResultAsync`.
- **Provider**: The external payment provider, reached from the browser only for card tokenization, with the public key.
- **Step**: The Redux value that selects the visible screen: 1 Product, 2 Card_Modal, 3 Summary, 4 Status.
- **Product_Screen**: Step 1, the catalog and the product detail with quantity selection.
- **Card_Modal**: Step 2, the modal with the sections "Tarjeta" and "Entrega".
- **Summary_Screen**: Step 3, the Material-style backdrop with the order summary and the pay button.
- **Status_Screen**: Step 4, the screen that shows the Transaction outcome.
- **Product**: A catalog item returned by `GET /products`, with `id`, `sku`, `name`, `description`, `imageUrl`, `priceInCents`, `currency` and `stock`.
- **Max_Quantity**: The value `min(stock, 5)` for the selected Product.
- **Fees**: The values `baseFeeInCents` and `deliveryFeeInCents` returned by `GET /fees`.
- **Card_Data**: The card number, CVC, expiry and card holder typed by the user.
- **Card_Token**: The single-use token the Provider returns for Card_Data.
- **Card_Summary**: The card brand and the last four digits.
- **Customer_Data**: The email, full name, phone, document type (CC, CE, NIT, PP) and document number of the buyer.
- **Delivery_Data**: The recipient name, phone, address line 1, optional address line 2, department, city and optional postal code.
- **Acceptance_Tokens**: The `acceptanceToken` and `acceptPersonalAuth` values, each with a token and a permalink, returned by `GET /acceptance-tokens`.
- **Transaction**: The purchase record returned by `POST /transactions` and `GET /transactions/:id`, with status PENDING, APPROVED, DECLINED, VOIDED or ERROR.
- **Final_Status**: One of APPROVED, DECLINED, VOIDED or ERROR.
- **Idempotency_Key**: The value sent in the `Idempotency-Key` header of `POST /transactions`.
- **Payment_Attempt**: The pay action tied to one Card_Token, with one Idempotency_Key and one request body. Every send of `POST /transactions` for that Card_Token, including resends and presses of the re-enabled pay button, belongs to the same Payment_Attempt.
- **Error_Envelope**: The JSON error body with a `code` field that the API returns for its own errors.
- **Poll_Cycle**: A sequence of at most 30 consecutive `GET /transactions/:id` calls, one every 2 s.
- **Checkout_Storage**: The single `localStorage` entry with the key `checkout:v1`.
- **Persisted_Snapshot**: The whitelisted data stored in the Checkout_Storage: step, product id, quantity, Customer_Data, Delivery_Data, Card_Summary, transaction id and a save timestamp.
- **Image_Script**: The script `web/scripts/generate-images.ts` that converts source images into WebP files with `sharp`.
- **Store_Images**: The WebP files committed under `web/public/images/`, one per seeded Product `imageUrl`.
- **Bundle_Test**: The Jest test in `web/src/tooling/bundle.test.ts` that builds the app and scans the emitted files.
- **Validators**: The pure functions that validate and format card, customer and delivery values.

## Requirements

### Requirement 1: Product catalog (HU-01)

**User Story:** As a shopper, I want to see the available products with price and stock, so that I can choose what to buy. (HU-01)

#### Acceptance Criteria

1. WHEN the Product_Screen mounts, THE Web_App SHALL request `GET /products` through the Api_Client.
2. WHILE the product request is pending, THE Product_Screen SHALL show skeleton cards with the same dimensions as the final product cards.
3. WHEN the product request succeeds, THE Product_Screen SHALL show one card per Product with its image, name, price formatted as `$ 120.000` (es-CO, no decimals) and stock.
4. WHEN a Product has stock 0, THE Product_Screen SHALL mark the card as "Agotado" and keep the card from being selected.
5. IF the product request fails, THEN THE Product_Screen SHALL show a Spanish error message and a "Reintentar" button.
6. WHEN the user activates "Reintentar", THE Product_Screen SHALL send the product request again.
7. THE Product_Screen SHALL render each product image with explicit `width` and `height` attributes and an `alt` text.
8. THE Product_Screen SHALL render images below the first visible row with `loading="lazy"`.

### Requirement 2: Product detail and quantity (HU-02)

**User Story:** As a shopper, I want to open a product and choose a quantity, so that I can start the purchase. (HU-02)

#### Acceptance Criteria

1. WHEN the user selects a Product with stock above 0, THE Product_Screen SHALL show the product detail with image, name, description, unit price and a quantity control.
2. THE Product_Screen SHALL limit the quantity control to values from 1 to Max_Quantity, with 1 as the initial value.
3. WHILE the quantity equals Max_Quantity, THE Product_Screen SHALL disable the increase control.
4. WHILE the quantity equals 1, THE Product_Screen SHALL disable the decrease control.
5. WHEN the user activates "Comprar", THE Web_App SHALL store the selected Product and quantity in the Redux state and set Step to 2.
6. WHEN the Product_Screen is shown after the user came back from a later step, THE Product_Screen SHALL show the stock values from a new `GET /products` response.

### Requirement 3: Navigation by step state (HU-02, HU-16)

**User Story:** As a shopper, I want the app to move between screens without changing the address, so that a reload never lands on a broken route. (HU-02, HU-16)

#### Acceptance Criteria

1. THE Web_App SHALL select the visible screen from the Step value in the Redux state.
2. THE Web_App SHALL keep the browser location path at `/` on every Step.
3. THE Web_App SHALL render the Product_Screen when Step is 1 or 2, the Card_Modal over the Product_Screen when Step is 2, the Summary_Screen when Step is 3 and the Status_Screen when Step is 4.
4. WHEN the Step changes, THE Web_App SHALL move keyboard focus to the first interactive element of the new screen.

### Requirement 4: Optimized product images (HU-01, HU-02)

**User Story:** As a shopper, I want product images that load fast without shifting the page, so that the store feels quick on a phone. (HU-01, HU-02)

#### Acceptance Criteria

1. THE Image_Script SHALL convert each source image into a WebP file in `web/public/images/` using `sharp`.
2. THE Web_App SHALL declare `sharp` and `fast-check` as devDependencies in `web/package.json`.
3. THE Image_Script SHALL produce each Store_Images file with a size below 150 KB.
4. THE Image_Script SHALL name each Store_Images file after the seeded Product `imageUrl` (for example `sku-001.webp`).
5. WHEN the Image_Script produces a file at or above 150 KB, THE Image_Script SHALL exit with a non-zero status and print the file name and size.
6. THE Web_App SHALL load Store_Images files from its own origin through the `imageUrl` path.
7. THE Store_Images files SHALL be committed to the repository, and no build or CI step SHALL run the Image_Script.
8. THE Web_App SHALL set `width` and `height` on every product image to the dimensions of the generated file.

### Requirement 5: Card and delivery modal (HU-03)

**User Story:** As a shopper, I want a modal where I enter card and delivery data, so that I can pay without leaving the store. (HU-03)

#### Acceptance Criteria

1. WHEN Step becomes 2, THE Card_Modal SHALL open with the sections "Tarjeta" and "Entrega".
2. WHEN the Card_Modal opens, THE Card_Modal SHALL move focus to the first field.
3. WHEN the user presses Esc or activates the close button, THE Card_Modal SHALL close and THE Web_App SHALL set Step to 1.
4. WHILE the Card_Modal is open, THE Web_App SHALL block scrolling of the page behind the modal.
5. WHILE the viewport width is below 600 px, THE Card_Modal SHALL use the full viewport width and scroll its content internally.
6. THE Card_Modal SHALL label every input with a visible label.
7. THE Card_Modal SHALL keep focus inside the modal while the modal is open.
8. WHEN the Card_Modal closes, THE Web_App SHALL return focus to the control that opened the modal.

### Requirement 6: Card validation (HU-04)

**User Story:** As a shopper, I want my card data validated as I fill it in, so that I find mistakes before paying. (HU-04)

#### Acceptance Criteria

1. THE Card_Modal SHALL group the digits of the card number in blocks of 4 while the user types.
2. WHEN the card number starts with 4, THE Validators SHALL classify the brand as VISA and accept 13, 16 or 19 digits.
3. WHEN the card number starts with 51 to 55 or with 2221 to 2720, THE Validators SHALL classify the brand as MasterCard and accept 16 digits.
4. IF the card number belongs to no accepted brand, THEN THE Card_Modal SHALL show the error "Solo aceptamos tarjetas VISA o MasterCard".
5. IF the card number fails the Luhn check, THEN THE Card_Modal SHALL show the error "Número de tarjeta inválido".
6. WHEN the brand is detected, THE Card_Modal SHALL show the brand logo inside the card number field.
7. THE Validators SHALL accept a card holder of 5 to 50 characters made of letters (accents and ñ included) and spaces.
8. THE Validators SHALL accept an expiry in the format MM/AA that is not earlier than the current month and not later than 15 years ahead.
9. THE Validators SHALL accept a CVC of exactly 3 digits, and THE Card_Modal SHALL render the CVC input with `type="password"`.
10. THE Card_Modal SHALL offer installments from 1 to 36 with 1 as the default.
11. THE Card_Modal SHALL render the card number, expiry and CVC inputs with `inputmode="numeric"`.
12. WHEN a field loses focus with a value that fails validation, THE Card_Modal SHALL show the error of that field.
13. WHILE the user types the first character of a field, THE Card_Modal SHALL show no error for that field.

### Requirement 7: Customer and delivery validation (HU-05)

**User Story:** As a shopper, I want my contact and delivery data validated, so that the order can reach me. (HU-05)

#### Acceptance Criteria

1. THE Validators SHALL accept a full name of 3 to 80 characters and an email of at most 120 characters in a valid email format.
2. THE Validators SHALL accept a phone of 10 digits that starts with 3.
3. WHEN the document type is CC or CE, THE Validators SHALL accept a document number of 6 to 10 digits.
4. WHEN the document type is NIT, THE Validators SHALL accept a document number of 9 to 10 digits.
5. WHEN the document type is PP, THE Validators SHALL accept a document number of 6 to 12 alphanumeric characters.
6. THE Validators SHALL accept an address line 1 of 5 to 120 characters, an optional address line 2 of at most 60 characters, a city of 2 to 60 characters and an optional postal code of 6 digits.
7. THE Card_Modal SHALL offer a closed list of the 32 departments of Colombia and "Bogotá D.C." for the department field.
8. WHEN the user submits the Card_Modal with at least one invalid field, THE Card_Modal SHALL send no API request, show the error of every invalid field and move focus to the first invalid field.
9. THE Card_Modal SHALL require the document type and document number.

### Requirement 8: Card tokenization and customer save (HU-06)

**User Story:** As a shopper, I want my card tokenized in the browser and my data saved, so that I can review the order before paying. (HU-06)

#### Acceptance Criteria

1. WHEN the user submits the Card_Modal with all fields valid, THE Web_App SHALL request `GET /acceptance-tokens` and `GET /fees` through the Api_Client.
2. WHEN the user submits the Card_Modal with all fields valid, THE Web_App SHALL send the Card_Data to the Provider tokenization endpoint with the public key from `VITE_PAYMENT_PUBLIC_KEY`.
3. WHEN the Provider returns a Card_Token, THE Web_App SHALL send Customer_Data to `POST /customers` and store the returned customer id in the Redux state.
4. WHEN the Card_Token and the customer id are available, THE Web_App SHALL keep the Card_Token, Acceptance_Tokens and Fees in memory in the Redux state and set Step to 3.
5. THE Web_App SHALL keep Card_Data in Card_Modal component state only, send it only to the Provider tokenization endpoint, and never put it in the Redux state, the Checkout_Storage or a log.
6. IF the Provider answers the tokenization request with HTTP 422, THEN THE Card_Modal SHALL stay open and show "Revisa los datos de tu tarjeta".
7. IF the tokenization request, the acceptance tokens request, the fees request or the customer request fails for another reason, THEN THE Card_Modal SHALL stay open and show a Spanish error message with a retry option.
8. WHILE the submit sequence runs, THE Card_Modal SHALL disable the submit button and show a progress indicator.
9. WHEN the user returns to the Card_Modal from the Summary_Screen with "Editar", THE Card_Modal SHALL show the stored Customer_Data and Delivery_Data and ask again for the card number, expiry and CVC.
10. WHEN the user submits the Card_Modal with all fields valid, THE Card_Modal SHALL pass the Card_Data as an argument to the submit thunk, and THE submit thunk SHALL hand the Card_Data to the tokenization client and drop it without storing it in any Redux action payload or state.

### Requirement 9: Order summary (HU-07)

**User Story:** As a shopper, I want a clear summary of the order, so that I know exactly what I will pay. (HU-07)

#### Acceptance Criteria

1. WHEN Step becomes 3, THE Summary_Screen SHALL slide a front layer up over the product layer in a duration from 200 ms to 300 ms.
2. WHILE the user prefers reduced motion, THE Summary_Screen SHALL show the front layer without animation.
3. THE Summary_Screen SHALL show the product name and quantity, the subtotal (unit price multiplied by quantity), the base fee, the delivery fee and the total, each formatted as `$ 120.000`.
4. THE Summary_Screen SHALL compute the total as subtotal plus base fee plus delivery fee, in integer cents, from the product price and the Fees.
5. THE Summary_Screen SHALL show the masked card as the brand, four bullets and the last four digits (for example "VISA •••• 4242"), the installments and the delivery address.
6. WHEN the user activates "Editar", THE Web_App SHALL set Step to 2.
7. THE Summary_Screen SHALL show two unchecked checkboxes, one for the terms and one for the personal data authorization, each with a link to the matching permalink from the Acceptance_Tokens.
8. WHILE at least one of the two checkboxes is unchecked, THE Summary_Screen SHALL disable the button "Pagar $ X", where X is the formatted total.

### Requirement 10: Pay (HU-08)

**User Story:** As a shopper, I want to pay once and get clear feedback if something fails, so that I never pay twice by accident. (HU-08)

#### Acceptance Criteria

1. WHEN the user activates "Pagar $ X" with both checkboxes checked, THE Web_App SHALL send `POST /transactions` with `productId`, `quantity`, `customerId`, the Delivery_Data, `payment` (Card_Token, installments, brand and last four), `acceptanceToken` and `acceptPersonalAuth`, and SHALL send no amount.
2. THE Web_App SHALL send the `Idempotency-Key` header in every `POST /transactions` request, with one Idempotency_Key generated per Payment_Attempt.
3. WHEN the user activates "Pagar $ X", THE Summary_Screen SHALL disable the pay button and show a spinner until the API answers.
4. WHEN the API answers 201 or 200, THE Web_App SHALL store the Transaction id, the Card_Summary and the Transaction amounts in the Redux state and set Step to 4.
5. IF the API answers 409 `IDEMPOTENCY_KEY_IN_PROGRESS`, or the `POST /transactions` request ends in a network error, or the API answers an HTTP 5xx without the Error_Envelope, or the API answers a 2xx whose body is invalid or unreadable JSON (ApiError kind `invalid-json`, an unknown outcome in which the charge may exist, handled exactly like a network error), THEN THE Web_App SHALL resend the same request with the same Idempotency_Key after 1 s, at most 3 times.
6. IF the API still answers 409 `IDEMPOTENCY_KEY_IN_PROGRESS` after the third resend, THEN THE Web_App SHALL set Step to 4 and keep the Status_Screen in a "Tu pago sigue en proceso" state with a "Consultar de nuevo" button. WHEN the user activates "Consultar de nuevo" in that state and no Transaction id exists, THE Web_App SHALL resend the same `POST /transactions` request with the same Idempotency_Key once and never generate a new key.
7. IF the API answers 409 `INSUFFICIENT_STOCK`, THEN THE Summary_Screen SHALL show "No hay unidades suficientes de este producto" with the available stock from `details` and a button to go back to the Product_Screen.
8. IF the API answers 502 `PAYMENT_PROVIDER_ERROR` (the single-use Card_Token or an acceptance token was rejected), THEN THE Summary_Screen SHALL show a Spanish error message and "Intentar de nuevo". WHEN the user activates "Intentar de nuevo" in that state, THE Web_App SHALL set Step to 2, keep the product, quantity, Customer_Data and Delivery_Data, discard the Card_Token, the Acceptance_Tokens and the Fees, and ask again for the Card_Data. WHEN the user then submits the Card_Modal, THE Web_App SHALL tokenize the card again, request `GET /acceptance-tokens` and `GET /fees` again, and use a new Idempotency_Key for the next `POST /transactions`.
9. IF the API answers 400, 404, 413, 415, 422, 429 or 500 with the Error_Envelope, THEN THE Summary_Screen SHALL show a Spanish message chosen by the error `code` and re-enable the pay button. IF the third resend of criterion 5 ends in a network error, an HTTP 5xx without the Error_Envelope or a 2xx with invalid or unreadable JSON (ApiError kind `invalid-json`), THEN THE Summary_Screen SHALL show the message "No pudimos conectar con el servidor. Revisa tu conexión" and re-enable the pay button.
10. WHEN the user activates the re-enabled "Pagar $ X" after a failure of criterion 9, THE Web_App SHALL send the same Payment_Attempt again with the same Idempotency_Key and the same body, and SHALL generate a new Idempotency_Key only when a new Card_Token exists (after "Intentar de nuevo" or "Editar" followed by a new tokenization).
11. THE Web_App SHALL never display the raw `message` text of an API error.

### Requirement 11: Status polling (HU-14)

**User Story:** As a shopper, I want to see the result of my payment as soon as it is known, so that I know whether the purchase went through. (HU-14)

#### Acceptance Criteria

1. WHEN Step becomes 4 with a Transaction id, THE Status_Screen SHALL start a Poll_Cycle with `GET /transactions/:id`.
2. WHILE the Transaction status is PENDING, THE Status_Screen SHALL show "Procesando tu pago" and send one poll every 2 s.
3. WHEN a poll returns a Final_Status, THE Status_Screen SHALL stop polling and show the matching variant (approved, declined, voided or error) with the Transaction reference, the total and the masked card.
4. IF a Poll_Cycle completes 30 polls with the status still PENDING, THEN THE Status_Screen SHALL show "Tu pago sigue en proceso" and a "Consultar de nuevo" button.
5. WHEN the user activates "Consultar de nuevo" and a Transaction id exists, THE Status_Screen SHALL start a new Poll_Cycle for the same Transaction id. (Without a Transaction id the button follows criterion 6 of Requirement 10.)
6. IF one poll fails with a network error, an HTTP 5xx or an HTTP 429 `TOO_MANY_REQUESTS`, THEN THE Status_Screen SHALL keep polling and count that poll in the Poll_Cycle.
7. IF a poll returns 404 `TRANSACTION_NOT_FOUND`, THEN THE Status_Screen SHALL stop polling and show the error variant.
8. WHEN the Status_Screen unmounts, THE Web_App SHALL cancel the pending timer and ignore any late poll response.
9. THE Status_Screen SHALL create no new Transaction at any time.
10. WHERE the Transaction carries a `statusReason`, THE Status_Screen SHALL show a Spanish message for the reasons `PROVIDER_UNREACHABLE` and `AMOUNT_MISMATCH` and a generic Spanish message for any other value.

### Requirement 12: Result actions and return to the store (HU-15)

**User Story:** As a shopper, I want to return to the store or try again after the result, so that I can continue shopping. (HU-15)

#### Acceptance Criteria

1. WHEN the Final_Status is APPROVED, THE Status_Screen SHALL show a visible countdown from 10 s to 0 s.
2. WHEN the countdown reaches 0 s, THE Web_App SHALL clear the checkout state, remove the Checkout_Storage entry and set Step to 1.
3. WHEN the Final_Status is APPROVED, THE Status_Screen SHALL show the button "Volver a la tienda" that performs the same actions as the end of the countdown.
4. WHEN the Final_Status is DECLINED, VOIDED or ERROR, THE Status_Screen SHALL show the buttons "Intentar de nuevo" and "Volver a la tienda".
5. WHILE the Final_Status is DECLINED, VOIDED or ERROR, THE Status_Screen SHALL keep the screen open and start no countdown or automatic redirect.
6. WHEN the user activates "Intentar de nuevo", THE Web_App SHALL keep the stored product, quantity, Customer_Data and Delivery_Data, discard the Transaction id and the Card_Token, and set Step to 2.
7. WHEN the user activates "Volver a la tienda", THE Web_App SHALL clear the checkout state, remove the Checkout_Storage entry and set Step to 1.
8. WHEN Step becomes 1 after a Final_Status, THE Product_Screen SHALL request `GET /products` so that the stock shown includes the result of the Transaction.
9. WHILE the user prefers reduced motion, THE Status_Screen SHALL show the countdown as text without animation.

### Requirement 13: Progress persistence (HU-16)

**User Story:** As a shopper, I want to resume my checkout after a refresh, so that I do not lose my progress. (HU-16)

#### Acceptance Criteria

1. WHEN the Redux state changes, THE Web_App SHALL write the Persisted_Snapshot to the Checkout_Storage.
2. THE Web_App SHALL store in the Persisted_Snapshot only the step, product id, quantity, Customer_Data, Delivery_Data, Card_Summary, transaction id and save timestamp.
3. THE Web_App SHALL exclude the card number, CVC, expiry, card holder, Card_Token and Acceptance_Tokens from the Checkout_Storage.
4. WHEN the Web_App starts, THE Web_App SHALL read the Checkout_Storage and validate it against a schema.
5. IF the Checkout_Storage entry is missing, fails schema validation or cannot be parsed, THEN THE Web_App SHALL discard the entry and start at Step 1.
6. IF the save timestamp is 24 hours or older, THEN THE Web_App SHALL remove the entry and start at Step 1.
7. WHEN the stored step is 1, 2 or 4, THE Web_App SHALL start at the same step, and WHEN the stored step is 3, THE Web_App SHALL start at Step 2.
8. WHEN the Web_App restores Step 2, THE Card_Modal SHALL show the stored Customer_Data and Delivery_Data and ask for the card number, expiry, CVC and card holder.
9. WHEN the Web_App restores Step 4, THE Status_Screen SHALL resume polling the stored Transaction id and SHALL create no new Transaction.
10. IF the stored step is 2 and the stored product id is missing from a new `GET /products` response, THEN THE Web_App SHALL clear the checkout state and start at Step 1.
11. IF writing to `localStorage` fails, THEN THE Web_App SHALL continue without persistence and show no error to the user.
12. THE Web_App SHALL read and write only the key `checkout:v1`.
13. IF the stored step is 4 and the stored transaction id is missing, THEN THE Web_App SHALL clear the checkout state and start at Step 1.

### Requirement 14: Spanish error messages (HU-08, HU-14)

**User Story:** As a shopper, I want errors in my own language, so that I understand what went wrong. (HU-08, HU-14)

#### Acceptance Criteria

1. THE Web_App SHALL translate each API error `code` listed in the Error_Catalog of `.kiro/steering/api-contract.md` into a fixed Spanish message.
2. IF the API answers with a `code` that has no translation, THEN THE Web_App SHALL show the generic Spanish message "Algo salió mal. Intenta de nuevo".
3. IF the Api_Client returns a `network` error, THEN THE Web_App SHALL show the Spanish message "No pudimos conectar con el servidor. Revisa tu conexión".
4. IF the API answers 429 `TOO_MANY_REQUESTS`, THEN THE Web_App SHALL show a Spanish message asking the user to wait before trying again.
5. THE Web_App SHALL never log or display Card_Data, the Card_Token or the private key.

### Requirement 15: Responsive, accessible and CSP-safe UI (HU-01 to HU-08, HU-14, HU-15)

**User Story:** As a shopper on any device, I want the store to be usable from 320 px wide, so that I can buy from my phone. (HU-01 to HU-08, HU-14, HU-15)

#### Acceptance Criteria

1. THE Web_App SHALL show no horizontal scroll from a viewport width of 320 px to 1440 px on every Step.
2. THE Web_App SHALL render every button, link and checkbox with a touch target of at least 44 by 44 px.
3. THE Web_App SHALL show a visible focus indicator on every interactive element.
4. THE Web_App SHALL use text and background colors with a contrast ratio of at least 4.5:1.
5. THE Web_App SHALL style components with CSS Modules and SHALL render no inline `<style>` or `<script>` element.
6. THE Web_App SHALL serve images, logos and icons as files or React components and SHALL emit no `data:image` URI in the build output.
7. WHILE the user prefers reduced motion, THE Web_App SHALL disable transitions and animations.
8. THE Web_App SHALL connect only to its own origin and to the Provider origin from `VITE_PAYMENT_API_URL`.

### Requirement 16: Quality gates (HU-01 to HU-08, HU-14 to HU-16)

**User Story:** As a maintainer, I want the web app tested and linted to the project standard, so that the coverage and quality gates pass. (HU-01 to HU-08, HU-14 to HU-16)

#### Acceptance Criteria

1. THE Web_App SHALL reach at least 80% statements, branches, functions and lines coverage in `npm test -- --coverage` inside `web/`.
2. THE Web_App SHALL include property-based tests written with `fast-check` for the Luhn check, the brand detection, the expiry validation, the document validation by type and the money formatter.
3. WHEN screen 1 replaces the placeholder page, THE Bundle_Test SHALL use an `APP_MARKER` text that the real Product_Screen renders in the emitted JavaScript.
4. THE Web_App SHALL pass `npm run lint` and `npx tsc --noEmit` inside `web/` with no errors.
5. THE Web_App SHALL use thunks written with neverthrow `Result` and `ResultAsync` and SHALL throw no exception for business errors.
6. THE Web_App tests SHALL mock the API and the Provider tokenization endpoint with msw and SHALL make no real network call.
7. THE Web_App tests SHALL use only fake values such as `pub_test_fake` for keys and tokens.
8. THE Web_App SHALL contain no occurrence of the words listed in `.kiro/private/forbidden-words.txt`, and `bash scripts/check-forbidden-words.sh` SHALL report nothing.
9. THE Web_App tests SHALL verify that the Checkout_Storage never contains the card number or the CVC after a complete Card_Modal submission.
10. THE Web_App tests SHALL verify that the Redux state never holds the card number or the CVC after a complete Card_Modal submission.
11. THE Web_App tests SHALL verify that a `POST /transactions` retry after a network error, an HTTP 5xx without the Error_Envelope or a 2xx with invalid or unreadable JSON (ApiError kind `invalid-json`) reuses the same Idempotency_Key and the same body, and that a new Card_Token produces a new Idempotency_Key.
