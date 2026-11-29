import type { ThunkAction, UnknownAction } from '@reduxjs/toolkit';
import { err, ok, type Result } from 'neverthrow';
import { payStuck, paySucceeded } from '../../app/session-actions';
import type { RootState, ThunkExtraArgument } from '../../app/store';
import type { ApiError } from '../../shared/api/client';
import { isErrorEnvelope } from '../../shared/api/error-messages';
import { endpoints } from '../../shared/api/endpoints';
import { generateIdempotencyKey } from '../../shared/api/idempotency-key';
import type {
  CreateTransactionBody,
  DeliveryDraft,
  TransactionDetailResponse,
  TransactionResponse,
  TransactionStatus,
} from '../../shared/api/types';
import { setStep } from '../checkout/checkout-slice';
import {
  attemptStarted,
  payFailed,
  payStarted,
  pollSettled,
  pollStarted,
  pollTicked,
  type PayFailure,
  type PaymentAttempt,
} from './transaction-slice';

export const RETRY_DELAY_MS = 1000;
export const MAX_RETRIES = 3;

export type Wait = (ms: number) => Promise<void>;

const defaultWait: Wait = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

// What attemptCreate reports when it gives up: a typed pay failure, or a 409 IDEMPOTENCY_KEY_IN_PROGRESS
// that never cleared (the server may still be creating the transaction).
export type CreateFailure = PayFailure | 'still-in-progress';

type PayThunk = ThunkAction<Promise<void>, RootState, ThunkExtraArgument, UnknownAction>;

function isCurrentAttempt(getState: () => RootState, key: string): boolean {
  return getState().transaction.attempt?.key === key;
}

export interface PayTransactionOptions {
  readonly wait?: Wait;
}

const NETWORK_FAILURE: ApiError = { kind: 'network' };

function isCode(error: ApiError, status: number, code: string): boolean {
  return error.kind === 'http' && error.status === status && hasCode(error.body, code);
}

function hasCode(body: unknown, code: string): boolean {
  return isErrorEnvelope(body) && body.code === code;
}

// Unknown outcome: the charge may already exist. A network error, an HTTP 5xx whose body is not an
// Error_Envelope, or a 2xx whose body is not valid JSON. A 5xx WITH an envelope (500 INTERNAL_ERROR,
// 502 PAYMENT_PROVIDER_ERROR) is a definite answer and is not an unknown outcome.
export function isUnknownOutcome(error: ApiError): boolean {
  return (
    error.kind === 'network' ||
    error.kind === 'invalid-json' ||
    (error.kind === 'http' && error.status >= 500 && !isErrorEnvelope(error.body))
  );
}

// Maps one failed request to a typed failure. Insufficient stock keeps the ApiError so the
// summary screen can read `details` (available=<n>).
function classify(error: ApiError): PayFailure {
  if (isCode(error, 502, 'PAYMENT_PROVIDER_ERROR')) {
    return 'provider-error';
  }
  return error;
}

// Sends the create request and resends it, with the SAME key and body, after RETRY_DELAY_MS at most
// MAX_RETRIES times when the answer is 409 IDEMPOTENCY_KEY_IN_PROGRESS or an unknown outcome. All
// triggers share one counter. A retry never generates a key. `isCurrent` is checked after each wait:
// when the attempt was reset meanwhile (clearCheckout, restart), nothing is resent and the caller
// discards the result.
export async function attemptCreate(
  body: CreateTransactionBody,
  key: string,
  attempt = 0,
  wait: Wait = defaultWait,
  isCurrent: () => boolean = () => true,
): Promise<Result<TransactionResponse, CreateFailure>> {
  const result = await endpoints.createTransaction(body, key);
  if (result.isOk()) {
    return ok(result.value);
  }
  const error = result.error;
  const inProgress = isCode(error, 409, 'IDEMPOTENCY_KEY_IN_PROGRESS');
  if (inProgress || isUnknownOutcome(error)) {
    if (attempt >= MAX_RETRIES) {
      return err(inProgress ? 'still-in-progress' : NETWORK_FAILURE);
    }
    await wait(RETRY_DELAY_MS);
    if (!isCurrent()) {
      return err(NETWORK_FAILURE);
    }
    return attemptCreate(body, key, attempt + 1, wait, isCurrent);
  }
  return err(classify(error));
}

function withoutBlank(value: string | undefined): string | undefined {
  return value === undefined || value.trim() === '' ? undefined : value;
}

// The body has no amount: the API computes every amount. Returns null when the state is incomplete.
export function buildCreateTransactionBody(state: RootState): CreateTransactionBody | null {
  const { selectedProductId, quantity } = state.product;
  const { customerId, cardToken, cardSummary, acceptanceTokens, installments, delivery } =
    state.checkout;
  if (
    selectedProductId === null ||
    customerId === null ||
    cardToken === null ||
    cardSummary === null ||
    acceptanceTokens === null
  ) {
    return null;
  }
  const addressLine2 = withoutBlank(delivery.addressLine2);
  const postalCode = withoutBlank(delivery.postalCode);
  const cleanDelivery: DeliveryDraft = {
    recipientName: delivery.recipientName,
    phone: delivery.phone,
    addressLine1: delivery.addressLine1,
    city: delivery.city,
    department: delivery.department,
    ...(addressLine2 === undefined ? {} : { addressLine2 }),
    ...(postalCode === undefined ? {} : { postalCode }),
  };
  return {
    productId: selectedProductId,
    quantity,
    customerId,
    delivery: cleanDelivery,
    payment: {
      cardToken,
      installments,
      brand: cardSummary.brand,
      lastFour: cardSummary.lastFour,
    },
    acceptanceToken: acceptanceTokens.acceptanceToken.token,
    acceptPersonalAuth: acceptanceTokens.acceptPersonalAuth.token,
  };
}

// "Pagar $ X". The Payment_Attempt is created only when `attempt` is null; every later press for the
// same Card_Token reuses the stored key and body. Only `attemptReset` clears it.
// A press while a request is in flight does nothing: `payStarted` runs synchronously, before the
// first await, so a second press already sees `pay.status === 'pending'`.
// After every await the thunk checks that the stored attempt still has the same key (by key, not by
// reference). If the attempt was reset meanwhile, the late result is returned without dispatching.
export function payTransaction(options: PayTransactionOptions = {}): PayThunk {
  return async (dispatch, getState) => {
    if (getState().transaction.pay.status === 'pending') {
      return;
    }
    const stored = getState().transaction.attempt;
    let attempt: PaymentAttempt;
    if (stored === null) {
      const body = buildCreateTransactionBody(getState());
      if (body === null) {
        dispatch(payFailed('provider-error'));
        return;
      }
      attempt = { key: generateIdempotencyKey(), body };
      dispatch(attemptStarted(attempt));
    } else {
      attempt = stored;
    }
    const isCurrent = () => isCurrentAttempt(getState, attempt.key);
    dispatch(payStarted());
    const outcome = await attemptCreate(attempt.body, attempt.key, 0, options.wait, isCurrent);
    if (!isCurrent()) {
      return;
    }
    if (outcome.isOk()) {
      dispatch(paySucceeded(outcome.value));
    } else if (outcome.error === 'still-in-progress') {
      dispatch(payStuck());
    } else {
      dispatch(payFailed(outcome.error));
    }
  };
}

// "Consultar de nuevo" on the stuck screen when there is no transaction id: resends the stored
// attempt once (same key, same body, no retry loop). 200/201 stores the transaction; another 409 or
// an unknown outcome keeps the stuck state. A definite failure (stock, provider, envelope error)
// returns to the summary with that failure, because the stuck screen cannot show it.
export function retryPendingCreate(): PayThunk {
  return async (dispatch, getState) => {
    const { attempt, id, pay } = getState().transaction;
    if (attempt === null || id !== null || pay.status === 'pending') {
      return;
    }
    dispatch(payStarted());
    const result = await endpoints.createTransaction(attempt.body, attempt.key);
    if (!isCurrentAttempt(getState, attempt.key)) {
      return;
    }
    if (result.isOk()) {
      dispatch(paySucceeded(result.value));
      return;
    }
    const error = result.error;
    if (isCode(error, 409, 'IDEMPOTENCY_KEY_IN_PROGRESS') || isUnknownOutcome(error)) {
      dispatch(payStuck());
      return;
    }
    dispatch(payFailed(classify(error)));
    dispatch(setStep(3));
  };
}

export const MAX_POLLS = 30;
export const POLL_INTERVAL_MS = 2000;

export type FinalStatus = Exclude<TransactionStatus, 'PENDING'>;

// What one poll result means for the Poll_Cycle. `continue` keeps polling; the other kinds end it.
export type PollDecision =
  | { readonly kind: 'final'; readonly detail: TransactionDetailResponse }
  | { readonly kind: 'continue'; readonly detail?: TransactionDetailResponse }
  | { readonly kind: 'stuck'; readonly detail?: TransactionDetailResponse }
  | { readonly kind: 'not-found' };

export function isFinalStatus(status: TransactionStatus): status is FinalStatus {
  return status !== 'PENDING';
}

// Pure. `pollsSoFar` is the number of polls finished before this result. A final status or a 404
// TRANSACTION_NOT_FOUND ends the cycle at once. Anything else (PENDING, network error, 5xx, 429, any
// other failure) counts as one poll and continues until the 30th, which yields `stuck`.
export function nextPollOutcome(
  result: Result<TransactionDetailResponse, ApiError>,
  pollsSoFar: number,
): PollDecision {
  const exhausted = pollsSoFar + 1 >= MAX_POLLS;
  if (result.isOk()) {
    const detail = result.value;
    if (isFinalStatus(detail.status)) {
      return { kind: 'final', detail };
    }
    return exhausted ? { kind: 'stuck', detail } : { kind: 'continue', detail };
  }
  if (isCode(result.error, 404, 'TRANSACTION_NOT_FOUND')) {
    return { kind: 'not-found' };
  }
  return exhausted ? { kind: 'stuck' } : { kind: 'continue' };
}

// Resolves after `ms`, or as soon as `signal` aborts. The timer is cleared on abort.
export type PollDelay = (ms: number, signal: AbortSignal) => Promise<void>;

export const abortableDelay: PollDelay = (ms, signal) =>
  new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });

export interface StartPollingOptions {
  readonly delay?: PollDelay;
}

// One Poll_Cycle: the first GET is sent immediately, then one every POLL_INTERVAL_MS. The counter is
// local, so a new call for the same id ("Consultar de nuevo") starts again at 0. Only GET
// /transactions/:id is called: polling never creates a transaction. After abort nothing is dispatched
// and the timer is cleared. The promise never rejects.
export function startPolling(
  transactionId: string,
  signal: AbortSignal,
  options: StartPollingOptions = {},
): PayThunk {
  const delay = options.delay ?? abortableDelay;
  return async (dispatch) => {
    if (signal.aborted) {
      return;
    }
    dispatch(pollStarted());
    let polls = 0;
    while (!signal.aborted) {
      const result = await endpoints.getTransaction(transactionId);
      if (signal.aborted) {
        return;
      }
      const decision = nextPollOutcome(result, polls);
      polls += 1;
      if (decision.kind === 'continue') {
        dispatch(pollTicked(decision.detail));
        await delay(POLL_INTERVAL_MS, signal);
        continue;
      }
      dispatch(
        pollSettled(
          decision.kind === 'not-found'
            ? { outcome: 'not-found' }
            : { outcome: decision.kind, detail: decision.detail },
        ),
      );
      return;
    }
  };
}
