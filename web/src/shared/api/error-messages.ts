import type { ApiError } from './client';

// Fixed Spanish messages, keyed by the `code` of the API error envelope. The API `message` field
// is English and is never shown (Requirement 10.11 and 14.5). Every code of the Error_Catalog in
// `.kiro/steering/api-contract.md` has an entry. Codes that the user cannot act on share the
// generic message.
const GENERIC = 'Algo salió mal. Intenta de nuevo.';
const NETWORK = 'No pudimos conectar con el servidor. Revisa tu conexión.';

const MESSAGES: ReadonlyMap<string, string> = new Map([
  ['VALIDATION_ERROR', 'Revisa los datos ingresados.'],
  ['MISSING_IDEMPOTENCY_KEY', GENERIC],
  ['INVALID_SIGNATURE', GENERIC],
  ['FORBIDDEN_ORIGIN', GENERIC],
  ['PRODUCT_NOT_FOUND', 'Este producto ya no está disponible.'],
  ['CUSTOMER_NOT_FOUND', GENERIC],
  ['TRANSACTION_NOT_FOUND', 'No encontramos tu pago.'],
  ['DELIVERY_NOT_FOUND', GENERIC],
  ['ROUTE_NOT_FOUND', GENERIC],
  ['INSUFFICIENT_STOCK', 'No hay unidades suficientes de este producto.'],
  ['IDEMPOTENCY_KEY_IN_PROGRESS', 'Tu pago sigue en proceso.'],
  ['PAYLOAD_TOO_LARGE', GENERIC],
  ['UNSUPPORTED_MEDIA_TYPE', GENERIC],
  ['IDEMPOTENCY_KEY_REUSED', GENERIC],
  ['TOO_MANY_REQUESTS', 'Hiciste demasiadas solicitudes. Espera un momento e intenta de nuevo.'],
  ['INTERNAL_ERROR', GENERIC],
  ['PAYMENT_PROVIDER_ERROR', 'No pudimos procesar tu pago. Intenta de nuevo.'],
]);

// Narrows an unknown error body to `{ code }` only. The `message` property is not part of the
// narrowed type, so a caller cannot read it through this guard.
export function isErrorEnvelope(body: unknown): body is { code: string } {
  return (
    typeof body === 'object' &&
    body !== null &&
    typeof (body as { code?: unknown }).code === 'string'
  );
}

// Returns the Spanish text for an API error. Network failures and unreadable 2xx bodies are
// unknown outcomes, so they get the connection message (Requirement 10.5 and 10.9).
export function describeApiError(error: ApiError): string {
  if (error.kind !== 'http') {
    return NETWORK;
  }
  if (!isErrorEnvelope(error.body)) {
    return GENERIC;
  }
  return MESSAGES.get(error.body.code) ?? GENERIC;
}
