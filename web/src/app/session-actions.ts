import { createAction } from '@reduxjs/toolkit';
import type { TransactionResponse } from '../shared/api/types';

// Actions that several slices react to. They live apart from the slices so no slice imports another.
// None of them carries card data: only the transaction response from our own API.

// "Volver a la tienda" and the countdown: every slice returns to its starting point.
export const clearCheckout = createAction('session/clearCheckout');

// "Intentar de nuevo" on the status screen: back to the card modal, same product and drafts.
export const restartAfterResult = createAction('session/restartAfterResult');

// The payment provider rejected the creation (502): back to the card modal, card asked again.
export const restartAfterProviderError = createAction('session/restartAfterProviderError');

// POST /transactions answered 200 or 201.
export const paySucceeded = createAction<TransactionResponse>('session/paySucceeded');

// POST /transactions kept answering 409 IDEMPOTENCY_KEY_IN_PROGRESS: no transaction id yet.
export const payStuck = createAction('session/payStuck');
