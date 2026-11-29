import { apiRequest } from './client';
import type {
  AcceptanceTokensResponse,
  CreateTransactionBody,
  CustomerDraft,
  CustomerResponse,
  Fees,
  Product,
  TransactionDetailResponse,
  TransactionResponse,
} from './types';

// Typed wrappers over `apiRequest`, one per route the SPA calls. Each returns a ResultAsync, so
// callers handle failures as data and never catch exceptions.
export const endpoints = {
  getProducts: () => apiRequest<Product[]>('/products'),

  getFees: () => apiRequest<Fees>('/fees'),

  getAcceptanceTokens: () => apiRequest<AcceptanceTokensResponse>('/acceptance-tokens'),

  upsertCustomer: (body: CustomerDraft) =>
    apiRequest<CustomerResponse>('/customers', { method: 'POST', body }),

  createTransaction: (body: CreateTransactionBody, idempotencyKey: string) =>
    apiRequest<TransactionResponse>('/transactions', {
      method: 'POST',
      body,
      headers: { 'Idempotency-Key': idempotencyKey },
    }),

  getTransaction: (id: string) =>
    apiRequest<TransactionDetailResponse>(`/transactions/${encodeURIComponent(id)}`),
};
