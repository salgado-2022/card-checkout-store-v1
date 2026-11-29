import { computeSubtotal, computeTotal, parseAvailableStock, payErrorView } from './summary';

describe('computeSubtotal and computeTotal', () => {
  it('multiplies the unit price by the quantity', () => {
    expect(computeSubtotal(12_000_000, 2)).toBe(24_000_000);
  });

  it('rejects values that are not non-negative safe integers', () => {
    expect(() => computeSubtotal(1.5, 1)).toThrow(RangeError);
    expect(() => computeSubtotal(-1, 1)).toThrow(RangeError);
    expect(() => computeTotal(100, 1, Number.NaN, 0)).toThrow(RangeError);
    expect(() => computeTotal(100, 1, 0, 2 ** 53)).toThrow(RangeError);
    expect(() => computeTotal(Number.MAX_SAFE_INTEGER, 5, 0, 0)).toThrow(RangeError);
  });
});

describe('parseAvailableStock', () => {
  it('reads the number after available= from the details', () => {
    expect(parseAvailableStock(['quantity: available=3'])).toBe(3);
  });

  it('skips details that are not strings or have no available value', () => {
    expect(
      parseAvailableStock([{ field: 'quantity' }, 'other rule', 'quantity: available=0']),
    ).toBe(0);
  });

  it('returns null when the details carry no stock number', () => {
    expect(parseAvailableStock(undefined)).toBeNull();
    expect(parseAvailableStock('quantity: available=2')).toBeNull();
    expect(parseAvailableStock(['quantity: rule'])).toBeNull();
  });
});

describe('payErrorView', () => {
  it('shows nothing when there is no failure', () => {
    expect(payErrorView(null)).toEqual({ kind: 'none' });
  });

  it('maps the stock failure stored as a plain string, without a number', () => {
    expect(payErrorView('insufficient-stock')).toEqual({
      kind: 'insufficient-stock',
      message: 'No hay unidades suficientes de este producto.',
      available: null,
    });
  });

  it('maps a 409 INSUFFICIENT_STOCK envelope to the stock view with the available units', () => {
    expect(
      payErrorView({
        kind: 'http',
        status: 409,
        body: { code: 'INSUFFICIENT_STOCK', details: ['quantity: available=2'] },
      }),
    ).toEqual({
      kind: 'insufficient-stock',
      message: 'No hay unidades suficientes de este producto.',
      available: 2,
    });
  });

  it('maps the provider failure, both as a string and as a 502 envelope', () => {
    const message = 'No pudimos procesar tu pago. Intenta de nuevo.';
    expect(payErrorView('provider-error')).toEqual({ kind: 'provider-error', message });
    expect(
      payErrorView({ kind: 'http', status: 502, body: { code: 'PAYMENT_PROVIDER_ERROR' } }),
    ).toEqual({ kind: 'provider-error', message });
  });

  it('falls back to the generic message for other codes, never echoing the API message', () => {
    expect(
      payErrorView({
        kind: 'http',
        status: 400,
        body: { code: 'VALIDATION_ERROR', message: 'raw english text' },
      }),
    ).toEqual({ kind: 'generic', message: 'Revisa los datos ingresados.' });
  });

  it('uses the connection message for network and unreadable-body failures', () => {
    const connection = 'No pudimos conectar con el servidor. Revisa tu conexión.';
    expect(payErrorView({ kind: 'network' })).toEqual({ kind: 'generic', message: connection });
    expect(payErrorView({ kind: 'invalid-json', status: 200 })).toEqual({
      kind: 'generic',
      message: connection,
    });
  });

  it('uses the generic message for an http body without an error envelope', () => {
    expect(payErrorView({ kind: 'http', status: 500, body: 'plain text' })).toEqual({
      kind: 'generic',
      message: 'Algo salió mal. Intenta de nuevo.',
    });
  });
});
