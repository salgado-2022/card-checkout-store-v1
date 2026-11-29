import type { ThunkAction, UnknownAction } from '@reduxjs/toolkit';
import { err, ok, ResultAsync, type Result } from 'neverthrow';
import type { RootState, ThunkExtraArgument } from '../../app/store';
import { endpoints } from '../../shared/api/endpoints';
import type { CustomerDraft } from '../../shared/api/types';
import { tokenizeCard, type CardData } from '../../shared/payment/tokenize-card';
import { attemptReset } from '../transaction/transaction-slice';
import { submitFailed, submitStarted, submitSucceeded, type SubmitError } from './checkout-slice';
import { detectBrand } from './validators/card-brand';
import { cardDigits, lastFourDigits } from './validators/card-mask';

export interface CardModalForm {
  readonly customer: CustomerDraft;
  readonly installments: number;
}

// Orchestrates the card modal submit: tokenize, then fetch acceptance tokens and fees and upsert
// the customer in parallel. It is a hand-written thunk, not createAsyncThunk, because that would
// copy its arguments into action.meta.arg.
// `card` is only handed to tokenizeCard and dropped when the thunk returns. Every action built here
// is made from the token, brand, last four, installments and API responses, never from `card`.
// A late answer is ignored: if the modal was closed during the submit, or a newer submit started
// after a close and reopen, the stored `requestId` no longer matches, so the Result is returned
// without dispatching anything.
let lastSubmitId = 0;

export function submitCardModal(
  card: CardData,
  form: CardModalForm,
): ThunkAction<Promise<Result<void, SubmitError>>, RootState, ThunkExtraArgument, UnknownAction> {
  return (dispatch, getState, config) => {
    lastSubmitId += 1;
    const requestId = lastSubmitId;
    dispatch(submitStarted(requestId));
    // Brand and last four are the only values derived from the number that leave this function.
    const number = cardDigits(card.number);
    const brand = detectBrand(number);
    const lastFour = lastFourDigits(number);
    if (config === undefined || brand === null) {
      dispatch(submitFailed('provider-error'));
      return Promise.resolve(err<void, SubmitError>('provider-error'));
    }
    const isStillPending = (): boolean => {
      const { submit } = getState().checkout;
      return submit.status === 'pending' && submit.requestId === requestId;
    };
    return tokenizeCard({ ...card, number }, config)
      .map(({ token }) => token)
      .mapErr((error): SubmitError =>
        error.kind === 'rejected' ? 'provider-rejected' : 'provider-error',
      )
      .andThen((cardToken) =>
        ResultAsync.combine([
          endpoints.getAcceptanceTokens(),
          endpoints.getFees(),
          endpoints.upsertCustomer(form.customer),
        ]).map(([acceptanceTokens, fees, customer]) => ({
          cardToken,
          acceptanceTokens,
          fees,
          customerId: customer.id,
        })),
      )
      .match(
        (result) => {
          if (isStillPending()) {
            dispatch(
              submitSucceeded({
                cardToken: result.cardToken,
                acceptanceTokens: result.acceptanceTokens,
                fees: result.fees,
                customerId: result.customerId,
                cardSummary: { brand, lastFour },
                installments: form.installments,
              }),
            );
            dispatch(attemptReset());
          }
          return ok<void, SubmitError>(undefined);
        },
        (error) => {
          if (isStillPending()) {
            dispatch(submitFailed(error));
          }
          return err<void, SubmitError>(error);
        },
      );
  };
}
