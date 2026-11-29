import { errAsync, okAsync, ResultAsync } from 'neverthrow';
import type { AppConfig } from '../../app/config';
import { withRequestTimeout } from '../api/request-signal';

// Card data as typed in the modal. This module is the only one that reads these fields.
export interface CardData {
  readonly number: string;
  readonly cvc: string;
  readonly expMonth: string;
  readonly expYear: string;
  readonly holder: string;
}

// Carries no card data and no provider body. Only the kind is exposed.
export type TokenizeError = { kind: 'rejected' } | { kind: 'network' } | { kind: 'unexpected' };

type TokenBody = { data: { id: string } };

function isTokenBody(value: unknown): value is TokenBody {
  if (typeof value !== 'object' || value === null || !('data' in value)) {
    return false;
  }
  const data: unknown = value.data;
  if (typeof data !== 'object' || data === null || !('id' in data)) {
    return false;
  }
  return typeof data.id === 'string' && data.id.length > 0;
}

// Sends the card straight to the payment host with the public key and returns the card token.
// Card data is only placed in the request body, never in the URL or in any error value.
// The request timeout and the optional caller `signal` are combined. A timeout or an abort maps to
// `network`, the same as any other failure before a response arrives.
export function tokenizeCard(
  card: CardData,
  config: Pick<AppConfig, 'paymentApiUrl' | 'paymentPublicKey'>,
  signal?: AbortSignal,
): ResultAsync<{ token: string }, TokenizeError> {
  const requestSignal = withRequestTimeout(signal);
  return ResultAsync.fromPromise(
    fetch(`${config.paymentApiUrl}/tokens/cards`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.paymentPublicKey}`,
      },
      body: JSON.stringify({
        number: card.number,
        cvc: card.cvc,
        exp_month: card.expMonth,
        exp_year: card.expYear,
        card_holder: card.holder,
      }),
      signal: requestSignal,
    }),
    (): TokenizeError => ({ kind: 'network' }),
  ).andThen((response) => {
    if (response.status === 422) {
      return errAsync<{ token: string }, TokenizeError>({ kind: 'rejected' });
    }
    if (!response.ok) {
      return errAsync<{ token: string }, TokenizeError>({ kind: 'unexpected' });
    }
    // A timeout or abort while the body is read is a network failure. Any other parse failure is
    // an unexpected response.
    return ResultAsync.fromPromise(response.json(), (): TokenizeError => ({
      kind: requestSignal.aborted ? 'network' : 'unexpected',
    })).andThen((body: unknown) =>
      isTokenBody(body)
        ? okAsync<{ token: string }, TokenizeError>({ token: body.data.id })
        : errAsync<{ token: string }, TokenizeError>({ kind: 'unexpected' }),
    );
  });
}
