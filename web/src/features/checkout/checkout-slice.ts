import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { ApiError } from '../../shared/api/client';
import type {
  AcceptanceTokensResponse,
  CardBrand,
  CustomerDraft,
  DeliveryDraft,
  Fees,
} from '../../shared/api/types';
import {
  clearCheckout,
  payStuck,
  paySucceeded,
  restartAfterProviderError,
  restartAfterResult,
} from '../../app/session-actions';

export type CheckoutStep = 1 | 2 | 3 | 4;

// Brand and last four digits only. The card number, CVC, expiry and holder never enter Redux.
export interface CardSummary {
  readonly brand: CardBrand;
  readonly lastFour: string;
}

export type SubmitError = ApiError | 'provider-rejected' | 'provider-error';

export interface SubmitState {
  readonly status: 'idle' | 'pending' | 'error';
  readonly error: SubmitError | null;
  /** Identifies the submit in flight, so a late answer from an older submit is ignored. */
  readonly requestId?: number;
}

export interface CheckoutState {
  readonly step: CheckoutStep;
  readonly customer: CustomerDraft;
  readonly delivery: DeliveryDraft;
  readonly installments: number;
  readonly cardSummary: CardSummary | null;
  readonly customerId: string | null;
  readonly cardToken: string | null;
  readonly acceptanceTokens: AcceptanceTokensResponse | null;
  readonly fees: Fees | null;
  readonly submit: SubmitState;
}

export const initialCustomerDraft: CustomerDraft = {
  fullName: '',
  email: '',
  phone: '',
  documentType: 'CC',
  documentNumber: '',
};

export const initialDeliveryDraft: DeliveryDraft = {
  recipientName: '',
  phone: '',
  addressLine1: '',
  city: '',
  department: '',
};

const idleSubmit: SubmitState = { status: 'idle', error: null };

export const initialCheckoutState: CheckoutState = {
  step: 1,
  customer: initialCustomerDraft,
  delivery: initialDeliveryDraft,
  installments: 1,
  cardSummary: null,
  customerId: null,
  cardToken: null,
  acceptanceTokens: null,
  fees: null,
  submit: idleSubmit,
};

export type CustomerFieldUpdate = {
  [K in keyof CustomerDraft]: { field: K; value: CustomerDraft[K] };
}[keyof CustomerDraft];

export type DeliveryFieldUpdate = {
  [K in keyof DeliveryDraft]-?: { field: K; value: string };
}[keyof DeliveryDraft];

export interface SubmitSucceededPayload {
  readonly cardToken: string;
  readonly acceptanceTokens: AcceptanceTokensResponse;
  readonly fees: Fees;
  readonly customerId: string;
  readonly cardSummary: CardSummary;
  readonly installments: number;
}

// `step` is the single source of navigation. No reducer or action here accepts Card_Data.
export const checkoutSlice = createSlice({
  name: 'checkout',
  initialState: initialCheckoutState,
  reducers: {
    setStep(state, action: PayloadAction<CheckoutStep>) {
      state.step = action.payload;
    },
    confirmSelection(state) {
      if (state.step === 1) {
        state.step = 2;
      }
    },
    updateCustomerField(state, action: PayloadAction<CustomerFieldUpdate>) {
      const { field, value } = action.payload;
      state.customer = { ...state.customer, [field]: value };
    },
    updateDeliveryField(state, action: PayloadAction<DeliveryFieldUpdate>) {
      const { field, value } = action.payload;
      state.delivery[field] = value;
    },
    submitStarted(state, action: PayloadAction<number | undefined>) {
      state.submit =
        action.payload === undefined
          ? { status: 'pending', error: null }
          : { status: 'pending', error: null, requestId: action.payload };
    },
    submitFailed(state, action: PayloadAction<SubmitError>) {
      state.submit = { status: 'error', error: action.payload };
    },
    submitSucceeded(state, action: PayloadAction<SubmitSucceededPayload>) {
      state.cardToken = action.payload.cardToken;
      state.acceptanceTokens = action.payload.acceptanceTokens;
      state.fees = action.payload.fees;
      state.customerId = action.payload.customerId;
      state.cardSummary = action.payload.cardSummary;
      state.installments = action.payload.installments;
      state.submit = idleSubmit;
      state.step = 3;
    },
    openEditFromSummary(state) {
      if (state.step === 3) {
        state.step = 2;
        state.cardToken = null;
        state.acceptanceTokens = null;
        state.fees = null;
        state.submit = idleSubmit;
      }
    },
    closeCardModal(state) {
      state.step = 1;
      state.submit = idleSubmit;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(clearCheckout, () => initialCheckoutState)
      .addCase(restartAfterResult, (state) => {
        state.step = 2;
        state.cardToken = null;
        state.acceptanceTokens = null;
        state.fees = null;
        state.customerId = null;
        state.cardSummary = null;
        state.submit = idleSubmit;
      })
      .addCase(restartAfterProviderError, (state) => {
        state.step = 2;
        state.cardToken = null;
        state.acceptanceTokens = null;
        state.fees = null;
        state.submit = idleSubmit;
      })
      .addCase(paySucceeded, (state) => {
        state.step = 4;
      })
      .addCase(payStuck, (state) => {
        state.step = 4;
      });
  },
});

export const {
  setStep,
  confirmSelection,
  updateCustomerField,
  updateDeliveryField,
  submitStarted,
  submitFailed,
  submitSucceeded,
  openEditFromSummary,
  closeCardModal,
} = checkoutSlice.actions;
export const checkoutReducer = checkoutSlice.reducer;
