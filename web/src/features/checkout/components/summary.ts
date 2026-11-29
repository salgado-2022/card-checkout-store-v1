import { describeApiError, isErrorEnvelope } from '../../../shared/api/error-messages';
import type { PayFailure } from '../../transaction/transaction-slice';

// Pure helpers of the summary screen. The API computes the real amounts (Decision D4): the values
// here only display what the shopper will pay, so they stay integer cents and never leave the page.

function assertCents(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative integer in cents, got ${value}`);
  }
}

// Subtotal: unit price multiplied by quantity, in integer cents.
export function computeSubtotal(priceInCents: number, quantity: number): number {
  assertCents('priceInCents', priceInCents);
  assertCents('quantity', quantity);
  return priceInCents * quantity;
}

// Total: subtotal plus base fee plus delivery fee, in integer cents.
export function computeTotal(
  priceInCents: number,
  quantity: number,
  baseFeeInCents: number,
  deliveryFeeInCents: number,
): number {
  assertCents('baseFeeInCents', baseFeeInCents);
  assertCents('deliveryFeeInCents', deliveryFeeInCents);
  const total = computeSubtotal(priceInCents, quantity) + baseFeeInCents + deliveryFeeInCents;
  assertCents('total', total);
  return total;
}

// The pay button stays enabled only when both acceptance checkboxes are checked.
export function isPayEnabled(termsChecked: boolean, personalAuthChecked: boolean): boolean {
  return termsChecked && personalAuthChecked;
}

export type PayErrorView =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'insufficient-stock';
      readonly message: string;
      readonly available: number | null;
    }
  | { readonly kind: 'provider-error'; readonly message: string }
  | { readonly kind: 'generic'; readonly message: string };

const STOCK_MESSAGE = describeApiError({
  kind: 'http',
  status: 409,
  body: { code: 'INSUFFICIENT_STOCK' },
});
const PROVIDER_MESSAGE = describeApiError({
  kind: 'http',
  status: 502,
  body: { code: 'PAYMENT_PROVIDER_ERROR' },
});

// Reads `available=<n>` from the `details` of a 409 INSUFFICIENT_STOCK envelope. Returns null when
// the API sent no such detail, so the screen shows the message without a number.
export function parseAvailableStock(details: unknown): number | null {
  if (!Array.isArray(details)) {
    return null;
  }
  for (const detail of details) {
    if (typeof detail !== 'string') {
      continue;
    }
    const match = /available=(\d+)/.exec(detail);
    if (match?.[1] !== undefined) {
      return Number(match[1]);
    }
  }
  return null;
}

function stockView(details: unknown): PayErrorView {
  return {
    kind: 'insufficient-stock',
    message: STOCK_MESSAGE,
    available: parseAvailableStock(details),
  };
}

// Maps the pay failure stored in the transaction slice to what the summary screen shows.
// The provider's raw message is never returned (Requirement 10.11).
export function payErrorView(failure: PayFailure | null): PayErrorView {
  if (failure === null) {
    return { kind: 'none' };
  }
  if (failure === 'insufficient-stock') {
    return { kind: 'insufficient-stock', message: STOCK_MESSAGE, available: null };
  }
  if (failure === 'provider-error') {
    return { kind: 'provider-error', message: PROVIDER_MESSAGE };
  }
  if (failure.kind === 'http' && isErrorEnvelope(failure.body)) {
    if (failure.body.code === 'INSUFFICIENT_STOCK') {
      return stockView((failure.body as { details?: unknown }).details);
    }
    if (failure.body.code === 'PAYMENT_PROVIDER_ERROR') {
      return { kind: 'provider-error', message: PROVIDER_MESSAGE };
    }
  }
  return { kind: 'generic', message: describeApiError(failure) };
}
