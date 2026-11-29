import {
  clearCheckout,
  payStuck,
  paySucceeded,
  restartAfterProviderError,
  restartAfterResult,
} from '../../app/session-actions';
import type {
  CreateTransactionBody,
  TransactionDetailResponse,
  TransactionResponse,
} from '../../shared/api/types';
import {
  attemptReset,
  attemptStarted,
  initialTransactionState,
  payFailed,
  payStarted,
  pollSettled,
  pollStarted,
  pollTicked,
  transactionReducer,
  type PaymentAttempt,
  type TransactionState,
} from './transaction-slice';

const amounts = {
  currency: 'COP',
  subtotalInCents: 12_000_000,
  baseFeeInCents: 300_000,
  deliveryFeeInCents: 800_000,
  totalInCents: 13_100_000,
};
const body: CreateTransactionBody = {
  productId: 'prod_test_fake',
  quantity: 1,
  customerId: 'cus_test_fake',
  delivery: {
    recipientName: 'Ana Perez',
    phone: '3001234567',
    addressLine1: 'Calle 1',
    city: 'Cali',
    department: 'Valle del Cauca',
  },
  payment: { cardToken: 'tok_test_fake', installments: 1, brand: 'VISA', lastFour: '4242' },
  acceptanceToken: 'acc_test_fake',
  acceptPersonalAuth: 'auth_test_fake',
};
const attempt: PaymentAttempt = { key: 'idem_test_fake', body };
const created: TransactionResponse = {
  id: 'txn_test_fake',
  reference: 'ORD-TEST',
  status: 'PENDING',
  amounts,
  deliveryId: 'del_test_fake',
  card: { brand: 'VISA', lastFour: '4242' },
  createdAt: '2026-11-27T10:00:00.000Z',
};
const approved: TransactionDetailResponse = {
  id: 'txn_test_fake',
  reference: 'ORD-TEST',
  status: 'APPROVED',
  amounts,
  deliveryId: 'del_test_fake',
  card: { brand: 'VISA', lastFour: '4242' },
  productId: 'prod_test_fake',
  quantity: 1,
  installments: 1,
  createdAt: '2026-11-27T10:00:00.000Z',
  updatedAt: '2026-11-27T10:00:05.000Z',
  finalizedAt: '2026-11-27T10:00:05.000Z',
};

function busyState(): TransactionState {
  let state = transactionReducer(initialTransactionState, attemptStarted(attempt));
  state = transactionReducer(state, paySucceeded(created));
  return transactionReducer(state, pollStarted());
}

describe('transaction slice', () => {
  it('starts empty and idle', () => {
    expect(initialTransactionState).toEqual({
      id: null,
      reference: null,
      status: null,
      statusReason: null,
      amounts: null,
      card: null,
      pollState: 'idle',
      pay: { status: 'idle', failure: null },
      attempt: null,
    });
  });

  it('stores and resets the payment attempt', () => {
    const started = transactionReducer(initialTransactionState, attemptStarted(attempt));
    expect(started.attempt).toEqual(attempt);
    expect(transactionReducer(started, attemptReset()).attempt).toBeNull();
  });

  it('tracks the pay request: started, then failed', () => {
    const pending = transactionReducer(initialTransactionState, payStarted());
    expect(pending.pay).toEqual({ status: 'pending', failure: null });
    const failed = transactionReducer(pending, payFailed('insufficient-stock'));
    expect(failed.pay).toEqual({ status: 'error', failure: 'insufficient-stock' });
    expect(transactionReducer(failed, payStarted()).pay).toEqual({
      status: 'pending',
      failure: null,
    });
  });

  it('paySucceeded stores the transaction and leaves polling idle', () => {
    const state = transactionReducer(
      transactionReducer(initialTransactionState, payStarted()),
      paySucceeded(created),
    );
    expect(state).toMatchObject({
      id: 'txn_test_fake',
      reference: 'ORD-TEST',
      status: 'PENDING',
      amounts,
      card: { brand: 'VISA', lastFour: '4242' },
      pollState: 'idle',
      pay: { status: 'idle', failure: null },
    });
  });

  it('payStuck marks the poll as stuck with no transaction id and keeps the attempt', () => {
    const state = transactionReducer(
      transactionReducer(initialTransactionState, attemptStarted(attempt)),
      payStuck(),
    );
    expect(state.pollState).toBe('stuck');
    expect(state.id).toBeNull();
    expect(state.attempt).toEqual(attempt);
  });

  it('pollStarted switches to polling', () => {
    expect(transactionReducer(initialTransactionState, pollStarted()).pollState).toBe('polling');
  });

  it('pollTicked without detail changes nothing', () => {
    const state = busyState();
    expect(transactionReducer(state, pollTicked(undefined))).toEqual(state);
    expect(transactionReducer(state, pollTicked())).toEqual(state);
  });

  it('pollTicked with detail updates status, reason, amounts and card and keeps polling', () => {
    const state = transactionReducer(
      busyState(),
      pollTicked({ ...approved, status: 'PENDING', statusReason: 'waiting' }),
    );
    expect(state).toMatchObject({
      status: 'PENDING',
      statusReason: 'waiting',
      pollState: 'polling',
    });
  });

  it('pollSettled with a final outcome settles and stores the detail without a reason', () => {
    const state = transactionReducer(
      busyState(),
      pollSettled({ outcome: 'final', detail: approved }),
    );
    expect(state).toMatchObject({ pollState: 'settled', status: 'APPROVED', statusReason: null });
  });

  it('a poll detail also fills the reference, so a reloaded session can show it', () => {
    const reloaded: TransactionState = { ...initialTransactionState, id: 'txn_test_fake' };
    const state = transactionReducer(reloaded, pollSettled({ outcome: 'final', detail: approved }));
    expect(state).toMatchObject({ reference: 'ORD-TEST', amounts, card: approved.card });
  });
  it('pollSettled maps stuck and not-found outcomes without detail', () => {
    expect(transactionReducer(busyState(), pollSettled({ outcome: 'stuck' })).pollState).toBe(
      'stuck',
    );
    const notFound = transactionReducer(busyState(), pollSettled({ outcome: 'not-found' }));
    expect(notFound.pollState).toBe('not-found');
    expect(notFound.status).toBe('PENDING');
  });

  it.each([
    ['clearCheckout', clearCheckout()],
    ['restartAfterResult', restartAfterResult()],
    ['restartAfterProviderError', restartAfterProviderError()],
  ])('%s returns the full initial state, attempt included', (_name, action) => {
    expect(transactionReducer(busyState(), action)).toEqual(initialTransactionState);
  });
});
