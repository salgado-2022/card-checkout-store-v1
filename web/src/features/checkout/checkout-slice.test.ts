import {
  clearCheckout,
  payStuck,
  paySucceeded,
  restartAfterProviderError,
  restartAfterResult,
} from '../../app/session-actions';
import type { AcceptanceTokensResponse, Fees, TransactionResponse } from '../../shared/api/types';
import {
  checkoutReducer,
  closeCardModal,
  confirmSelection,
  initialCheckoutState,
  openEditFromSummary,
  setStep,
  submitFailed,
  submitStarted,
  submitSucceeded,
  updateCustomerField,
  updateDeliveryField,
  type CheckoutState,
  type SubmitSucceededPayload,
} from './checkout-slice';

const acceptanceTokens: AcceptanceTokensResponse = {
  acceptanceToken: { token: 'acc_test_fake', permalink: 'https://example.test/terms' },
  acceptPersonalAuth: { token: 'auth_test_fake', permalink: 'https://example.test/data' },
};
const fees: Fees = { currency: 'COP', baseFeeInCents: 300_000, deliveryFeeInCents: 800_000 };
const succeeded: SubmitSucceededPayload = {
  cardToken: 'tok_test_fake',
  acceptanceTokens,
  fees,
  customerId: 'cus_test_fake',
  cardSummary: { brand: 'VISA', lastFour: '4242' },
  installments: 6,
};
const transaction: TransactionResponse = {
  id: 'txn_test_fake',
  reference: 'ORD-TEST',
  status: 'PENDING',
  amounts: {
    currency: 'COP',
    subtotalInCents: 12_000_000,
    baseFeeInCents: 300_000,
    deliveryFeeInCents: 800_000,
    totalInCents: 13_100_000,
  },
  deliveryId: 'del_test_fake',
  card: { brand: 'VISA', lastFour: '4242' },
  createdAt: '2026-11-27T10:00:00.000Z',
};

function atSummary(): CheckoutState {
  let state = checkoutReducer(
    initialCheckoutState,
    updateCustomerField({ field: 'fullName', value: 'Ana Perez' }),
  );
  state = checkoutReducer(state, updateDeliveryField({ field: 'city', value: 'Cali' }));
  state = checkoutReducer(state, setStep(2));
  return checkoutReducer(state, submitSucceeded(succeeded));
}

describe('checkout slice', () => {
  it('starts at step 1 with empty drafts and no card or token', () => {
    expect(initialCheckoutState).toEqual({
      step: 1,
      customer: { fullName: '', email: '', phone: '', documentType: 'CC', documentNumber: '' },
      delivery: { recipientName: '', phone: '', addressLine1: '', city: '', department: '' },
      installments: 1,
      cardSummary: null,
      customerId: null,
      cardToken: null,
      acceptanceTokens: null,
      fees: null,
      submit: { status: 'idle', error: null },
    });
  });

  it('sets the step', () => {
    expect(checkoutReducer(initialCheckoutState, setStep(4)).step).toBe(4);
  });

  it('confirmSelection moves from step 1 to step 2', () => {
    expect(checkoutReducer(initialCheckoutState, confirmSelection()).step).toBe(2);
  });

  it('confirmSelection does nothing outside step 1', () => {
    const state = checkoutReducer(initialCheckoutState, setStep(4));
    expect(checkoutReducer(state, confirmSelection())).toBe(state);
  });

  it('updates a customer field and keeps the others', () => {
    let state = checkoutReducer(
      initialCheckoutState,
      updateCustomerField({ field: 'email', value: 'ana@example.test' }),
    );
    state = checkoutReducer(state, updateCustomerField({ field: 'documentType', value: 'NIT' }));
    expect(state.customer).toEqual({
      fullName: '',
      email: 'ana@example.test',
      phone: '',
      documentType: 'NIT',
      documentNumber: '',
    });
  });

  it('updates required and optional delivery fields', () => {
    let state = checkoutReducer(
      initialCheckoutState,
      updateDeliveryField({ field: 'addressLine1', value: 'Calle 1' }),
    );
    state = checkoutReducer(state, updateDeliveryField({ field: 'addressLine2', value: 'Apto 4' }));
    state = checkoutReducer(state, updateDeliveryField({ field: 'postalCode', value: '110111' }));
    expect(state.delivery).toEqual({
      recipientName: '',
      phone: '',
      addressLine1: 'Calle 1',
      addressLine2: 'Apto 4',
      city: '',
      department: '',
      postalCode: '110111',
    });
  });

  it('marks the submit as pending and clears a previous error', () => {
    const failed = checkoutReducer(initialCheckoutState, submitFailed('provider-rejected'));
    expect(checkoutReducer(failed, submitStarted()).submit).toEqual({
      status: 'pending',
      error: null,
    });
  });

  it('stores the submit failure', () => {
    const state = checkoutReducer(initialCheckoutState, submitFailed({ kind: 'network' }));
    expect(state.submit).toEqual({ status: 'error', error: { kind: 'network' } });
  });

  it('submitSucceeded stores the token, tokens, fees, customer id, card summary and installments, then moves to step 3', () => {
    let state = checkoutReducer(initialCheckoutState, setStep(2));
    state = checkoutReducer(state, submitStarted());
    state = checkoutReducer(state, submitSucceeded(succeeded));
    expect(state).toMatchObject({
      step: 3,
      cardToken: 'tok_test_fake',
      acceptanceTokens,
      fees,
      customerId: 'cus_test_fake',
      cardSummary: { brand: 'VISA', lastFour: '4242' },
      installments: 6,
      submit: { status: 'idle', error: null },
    });
  });

  it('openEditFromSummary goes from step 3 to step 2 and drops token, tokens and fees', () => {
    const state = checkoutReducer(atSummary(), openEditFromSummary());
    expect(state).toMatchObject({
      step: 2,
      cardToken: null,
      acceptanceTokens: null,
      fees: null,
      submit: { status: 'idle', error: null },
    });
    expect(state.customer.fullName).toBe('Ana Perez');
    expect(state.cardSummary).toEqual({ brand: 'VISA', lastFour: '4242' });
  });

  it('openEditFromSummary does nothing outside step 3', () => {
    const state = checkoutReducer(initialCheckoutState, setStep(2));
    expect(checkoutReducer(state, openEditFromSummary())).toBe(state);
  });

  it('closeCardModal returns to step 1, resets the submit and keeps the drafts', () => {
    let state = checkoutReducer(initialCheckoutState, setStep(2));
    state = checkoutReducer(state, updateCustomerField({ field: 'fullName', value: 'Ana Perez' }));
    state = checkoutReducer(state, submitFailed('provider-error'));
    state = checkoutReducer(state, closeCardModal());
    expect(state.step).toBe(1);
    expect(state.submit).toEqual({ status: 'idle', error: null });
    expect(state.customer.fullName).toBe('Ana Perez');
  });

  it('clearCheckout returns the initial state', () => {
    expect(checkoutReducer(atSummary(), clearCheckout())).toEqual(initialCheckoutState);
  });

  it('restartAfterResult goes to step 2, keeps the drafts and drops the card, token, tokens, fees and customer id', () => {
    const state = checkoutReducer(
      checkoutReducer(atSummary(), submitFailed('provider-error')),
      restartAfterResult(),
    );
    expect(state).toMatchObject({
      step: 2,
      cardToken: null,
      acceptanceTokens: null,
      fees: null,
      customerId: null,
      cardSummary: null,
      submit: { status: 'idle', error: null },
    });
    expect(state.customer.fullName).toBe('Ana Perez');
    expect(state.delivery.city).toBe('Cali');
  });

  it('restartAfterProviderError goes to step 2, keeps the drafts and drops token, tokens and fees', () => {
    const state = checkoutReducer(
      checkoutReducer(atSummary(), submitFailed('provider-error')),
      restartAfterProviderError(),
    );
    expect(state).toMatchObject({
      step: 2,
      cardToken: null,
      acceptanceTokens: null,
      fees: null,
      submit: { status: 'idle', error: null },
    });
    expect(state.customer.fullName).toBe('Ana Perez');
    expect(state.delivery.city).toBe('Cali');
  });

  it('paySucceeded and payStuck move to step 4', () => {
    expect(checkoutReducer(atSummary(), paySucceeded(transaction)).step).toBe(4);
    expect(checkoutReducer(atSummary(), payStuck()).step).toBe(4);
  });
});
