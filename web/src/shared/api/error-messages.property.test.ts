import fc from 'fast-check';
import { describeApiError } from './error-messages';

// Feature: checkout-web, Property 12: API error codes map to a fixed Spanish message, and unknown codes fall back to the generic message

const GENERIC = 'Algo salió mal. Intenta de nuevo.';
const NETWORK = 'No pudimos conectar con el servidor. Revisa tu conexión.';

const KNOWN_MESSAGES: Readonly<Record<string, string>> = {
  VALIDATION_ERROR: 'Revisa los datos ingresados.',
  MISSING_IDEMPOTENCY_KEY: GENERIC,
  INVALID_SIGNATURE: GENERIC,
  FORBIDDEN_ORIGIN: GENERIC,
  PRODUCT_NOT_FOUND: 'Este producto ya no está disponible.',
  CUSTOMER_NOT_FOUND: GENERIC,
  TRANSACTION_NOT_FOUND: 'No encontramos tu pago.',
  DELIVERY_NOT_FOUND: GENERIC,
  ROUTE_NOT_FOUND: GENERIC,
  INSUFFICIENT_STOCK: 'No hay unidades suficientes de este producto.',
  IDEMPOTENCY_KEY_IN_PROGRESS: 'Tu pago sigue en proceso.',
  PAYLOAD_TOO_LARGE: GENERIC,
  UNSUPPORTED_MEDIA_TYPE: GENERIC,
  IDEMPOTENCY_KEY_REUSED: GENERIC,
  TOO_MANY_REQUESTS: 'Hiciste demasiadas solicitudes. Espera un momento e intenta de nuevo.',
  INTERNAL_ERROR: GENERIC,
  PAYMENT_PROVIDER_ERROR: 'No pudimos procesar tu pago. Intenta de nuevo.',
};

const KNOWN_CODES = Object.keys(KNOWN_MESSAGES);
const FIXED_MESSAGES = new Set<string>([...Object.values(KNOWN_MESSAGES), GENERIC, NETWORK]);
const RUNS = { numRuns: 200 };

describe('describeApiError (property 12)', () => {
  it('returns the fixed Spanish message for every catalog code, whatever the API message says', () => {
    fc.assert(
      fc.property(fc.constantFrom(...KNOWN_CODES), fc.string(), (code, message) => {
        const result = describeApiError({
          kind: 'http',
          status: 400,
          body: { statusCode: 400, code, message, details: [] },
        });

        expect(result).toBe(KNOWN_MESSAGES[code]);
        expect(result).not.toBe(message);
      }),
      RUNS,
    );
  });

  it('returns the generic message for any code outside the catalog', () => {
    fc.assert(
      fc.property(
        fc.string().filter((code) => !KNOWN_CODES.includes(code)),
        fc.string(),
        (code, message) => {
          const result = describeApiError({
            kind: 'http',
            status: 418,
            body: { code, message },
          });

          expect(result).toBe(GENERIC);
          expect(result).not.toBe(message);
        },
      ),
      RUNS,
    );
  });

  it('returns the connection message for any network error', () => {
    fc.assert(
      fc.property(fc.constant({ kind: 'network' as const }), (error) => {
        expect(describeApiError(error)).toBe(NETWORK);
      }),
      RUNS,
    );
  });

  it('only ever returns one of the fixed messages, never input text', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.record({ kind: fc.constant('network' as const) }),
          fc.record({ kind: fc.constant('invalid-json' as const), status: fc.integer() }),
          fc.record({
            kind: fc.constant('http' as const),
            status: fc.integer(),
            body: fc.oneof(
              fc.constant(null),
              fc.string(),
              fc.record({ code: fc.string(), message: fc.string() }),
            ),
          }),
        ),
        (error) => {
          expect(FIXED_MESSAGES.has(describeApiError(error))).toBe(true);
        },
      ),
      RUNS,
    );
  });
});
