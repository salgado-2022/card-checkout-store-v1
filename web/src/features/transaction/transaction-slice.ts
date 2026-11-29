import { createSlice, type Draft, type PayloadAction } from '@reduxjs/toolkit';
import type { ApiError } from '../../shared/api/client';
import type {
  CreateTransactionBody,
  TransactionAmounts,
  TransactionCard,
  TransactionDetailResponse,
  TransactionStatus,
} from '../../shared/api/types';
import {
  clearCheckout,
  payStuck,
  paySucceeded,
  restartAfterProviderError,
  restartAfterResult,
} from '../../app/session-actions';

export type PollState = 'idle' | 'polling' | 'stuck' | 'settled' | 'not-found';

export type PayFailure = ApiError | 'provider-error' | 'insufficient-stock';

// One Card_Token, one Idempotency_Key and one body. Memory only: never persisted.
export interface PaymentAttempt {
  readonly key: string;
  readonly body: CreateTransactionBody;
}

export interface PayState {
  readonly status: 'idle' | 'pending' | 'error';
  readonly failure: PayFailure | null;
}

export interface TransactionState {
  readonly id: string | null;
  readonly reference: string | null;
  readonly status: TransactionStatus | null;
  readonly statusReason: string | null;
  readonly amounts: TransactionAmounts | null;
  readonly card: TransactionCard | null;
  readonly pollState: PollState;
  readonly pay: PayState;
  readonly attempt: PaymentAttempt | null;
}

export const initialTransactionState: TransactionState = {
  id: null,
  reference: null,
  status: null,
  statusReason: null,
  amounts: null,
  card: null,
  pollState: 'idle',
  pay: { status: 'idle', failure: null },
  attempt: null,
};

export type PollOutcome = 'final' | 'stuck' | 'not-found';

export interface PollSettledPayload {
  readonly outcome: PollOutcome;
  readonly detail?: TransactionDetailResponse;
}

const settledPollState: Record<PollOutcome, PollState> = {
  final: 'settled',
  stuck: 'stuck',
  'not-found': 'not-found',
};

function applyDetail(
  state: Draft<TransactionState>,
  detail: TransactionDetailResponse | undefined,
): void {
  if (!detail) {
    return;
  }
  state.reference = detail.reference;
  state.status = detail.status;
  state.statusReason = detail.statusReason ?? null;
  state.amounts = detail.amounts;
  state.card = detail.card;
}

export const transactionSlice = createSlice({
  name: 'transaction',
  initialState: initialTransactionState,
  reducers: {
    attemptStarted(state, action: PayloadAction<PaymentAttempt>) {
      state.attempt = action.payload;
    },
    attemptReset(state) {
      state.attempt = null;
    },
    payStarted(state) {
      state.pay = { status: 'pending', failure: null };
    },
    payFailed(state, action: PayloadAction<PayFailure>) {
      state.pay = { status: 'error', failure: action.payload };
    },
    pollStarted(state) {
      state.pollState = 'polling';
    },
    pollTicked(state, action: PayloadAction<TransactionDetailResponse | undefined>) {
      applyDetail(state, action.payload);
    },
    pollSettled(state, action: PayloadAction<PollSettledPayload>) {
      state.pollState = settledPollState[action.payload.outcome];
      applyDetail(state, action.payload.detail);
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(paySucceeded, (state, action) => {
        state.id = action.payload.id;
        state.reference = action.payload.reference;
        state.status = action.payload.status;
        state.statusReason = null;
        state.amounts = action.payload.amounts;
        state.card = action.payload.card;
        state.pollState = 'idle';
        state.pay = initialTransactionState.pay;
      })
      .addCase(payStuck, (state) => {
        state.id = null;
        state.pollState = 'stuck';
        state.pay = initialTransactionState.pay;
      })
      .addCase(clearCheckout, () => initialTransactionState)
      .addCase(restartAfterResult, () => initialTransactionState)
      .addCase(restartAfterProviderError, () => initialTransactionState);
  },
});

export const {
  attemptStarted,
  attemptReset,
  payStarted,
  payFailed,
  pollStarted,
  pollTicked,
  pollSettled,
} = transactionSlice.actions;
export const transactionReducer = transactionSlice.reducer;
