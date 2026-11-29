import type { Middleware } from '@reduxjs/toolkit';
import { initialCustomerDraft, initialDeliveryDraft } from '../../features/checkout/checkout-slice';
import { toSnapshot, type PersistableState } from './snapshot';
import { CHECKOUT_STORAGE_KEY, type PersistedSnapshotV1 } from './storage-schema';

export type WritableStorage = Pick<Storage, 'setItem' | 'removeItem'>;

// Returns null when the browser denies access to `localStorage` (privacy mode, sandboxed frame).
export function getBrowserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

// A snapshot of the untouched checkout. Storing it would only keep an empty entry around.
function isEmptySnapshot(snapshot: PersistedSnapshotV1): boolean {
  const { customer, delivery } = snapshot;
  return (
    snapshot.step === 1 &&
    snapshot.productId === null &&
    snapshot.cardSummary === null &&
    snapshot.transactionId === null &&
    customer.fullName === initialCustomerDraft.fullName &&
    customer.email === initialCustomerDraft.email &&
    customer.phone === initialCustomerDraft.phone &&
    customer.documentType === initialCustomerDraft.documentType &&
    customer.documentNumber === initialCustomerDraft.documentNumber &&
    delivery.recipientName === initialDeliveryDraft.recipientName &&
    delivery.phone === initialDeliveryDraft.phone &&
    delivery.addressLine1 === initialDeliveryDraft.addressLine1 &&
    delivery.city === initialDeliveryDraft.city &&
    delivery.department === initialDeliveryDraft.department &&
    (delivery.addressLine2 ?? '') === '' &&
    (delivery.postalCode ?? '') === ''
  );
}

// The comparison key ignores `savedAt`, so an action that changes nothing persisted does not rewrite
// the entry or push its expiry forward.
function contentKey(snapshot: PersistedSnapshotV1): string {
  return JSON.stringify({ ...snapshot, savedAt: 0 });
}

// Writes the whitelisted snapshot after every action. Storage failures (quota, availability) are
// swallowed: the app keeps working without persistence and shows no error.
export function createPersistenceMiddleware(
  storage: WritableStorage | null,
  now: () => number = Date.now,
): Middleware<object, PersistableState> {
  return (store) => {
    // The state at start-up is what storage already holds (restored or empty), so it counts as written.
    let lastWritten = contentKey(toSnapshot(store.getState(), 0));
    return (next) => (action) => {
      const result = next(action);
      if (storage === null) {
        return result;
      }
      const snapshot = toSnapshot(store.getState(), now());
      const key = contentKey(snapshot);
      if (key === lastWritten) {
        return result;
      }
      try {
        if (isEmptySnapshot(snapshot)) {
          storage.removeItem(CHECKOUT_STORAGE_KEY);
        } else {
          storage.setItem(CHECKOUT_STORAGE_KEY, JSON.stringify(snapshot));
        }
        lastWritten = key;
      } catch {
        // Persistence is best effort. The next state change tries again.
      }
      return result;
    };
  };
}
