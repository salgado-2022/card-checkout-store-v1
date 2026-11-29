import { describeApiError, isErrorEnvelope } from './error-messages';

const GENERIC = 'Algo salió mal. Intenta de nuevo.';
const NETWORK = 'No pudimos conectar con el servidor. Revisa tu conexión.';

const httpError = (body: unknown, status = 400) => ({ kind: 'http' as const, status, body });

describe('describeApiError', () => {
  it.each([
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
  ])('maps the code %s to its fixed Spanish message', (code, expected) => {
    expect(
      describeApiError(httpError({ statusCode: 400, code, message: 'English', details: [] })),
    ).toBe(expected);
  });

  it('returns the generic message for a code outside the catalog', () => {
    expect(describeApiError(httpError({ code: 'SOMETHING_NEW' }))).toBe(GENERIC);
  });

  it('does not treat inherited object keys as codes', () => {
    expect(describeApiError(httpError({ code: 'constructor' }))).toBe(GENERIC);
    expect(describeApiError(httpError({ code: '__proto__' }))).toBe(GENERIC);
  });

  it('returns the generic message for an HTTP error without an envelope', () => {
    expect(describeApiError({ kind: 'http', status: 500, body: '<html>oops</html>' })).toBe(
      GENERIC,
    );
    expect(describeApiError(httpError(null, 502))).toBe(GENERIC);
  });

  it('returns the connection message for a network error', () => {
    expect(describeApiError({ kind: 'network' })).toBe(NETWORK);
  });

  it('returns the connection message for a 2xx body that is not JSON', () => {
    expect(describeApiError({ kind: 'invalid-json', status: 200 })).toBe(NETWORK);
  });

  it('never returns the API message text', () => {
    const message = 'Not enough stock for the requested quantity.';
    const result = describeApiError(
      httpError({ statusCode: 409, code: 'INSUFFICIENT_STOCK', message, details: [] }, 409),
    );

    expect(result).not.toContain(message);
  });
});

describe('isErrorEnvelope', () => {
  it('accepts an object with a string code', () => {
    expect(isErrorEnvelope({ code: 'INTERNAL_ERROR' })).toBe(true);
  });

  it.each([null, undefined, 'INTERNAL_ERROR', 42, {}, { code: 42 }, ['INTERNAL_ERROR']])(
    'rejects %p',
    (value) => {
      expect(isErrorEnvelope(value)).toBe(false);
    },
  );
});
