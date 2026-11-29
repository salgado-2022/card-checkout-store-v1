import { Result } from 'neverthrow';
import { initialCheckoutState } from '../../features/checkout/checkout-slice';
import { initialProductState } from '../../features/product/product-slice';
import { initialTransactionState } from '../../features/transaction/transaction-slice';
import type { PersistableState } from './snapshot';
import {
  CHECKOUT_STORAGE_KEY,
  parseSnapshot,
  SNAPSHOT_MAX_AGE_MS,
  type PersistedSnapshotV1,
} from './storage-schema';

export type ReadableStorage = Pick<Storage, 'getItem' | 'removeItem'>;

const parseJson = Result.fromThrowable(
  (text: string): unknown => JSON.parse(text),
  () => 'malformed-json' as const,
);

function discard(storage: ReadableStorage): undefined {
  try {
    storage.removeItem(CHECKOUT_STORAGE_KEY);
  } catch {
    // Nothing else to do: the entry is ignored either way.
  }
  return undefined;
}

function readItem(storage: ReadableStorage): string | null {
  try {
    return storage.getItem(CHECKOUT_STORAGE_KEY);
  } catch {
    return null;
  }
}

// A snapshot that cannot resume: step 4 needs the transaction to poll, steps 2 and 3 need a product.
function isResumable(snapshot: PersistedSnapshotV1): boolean {
  if (snapshot.step === 4) {
    return snapshot.transactionId !== null;
  }
  if (snapshot.step === 2 || snapshot.step === 3) {
    return snapshot.productId !== null;
  }
  return true;
}

// Builds the preloaded state from `checkout:v1`, or removes the entry and returns undefined when it is
// missing, malformed, invalid, expired or cannot resume. Step 3 resumes as step 2: the card is asked again.
export function restoreSnapshot(
  storage: ReadableStorage | null,
  now: number,
): PersistableState | undefined {
  if (storage === null) {
    return undefined;
  }
  const text = readItem(storage);
  if (text === null) {
    return undefined;
  }
  const snapshot = parseJson(text).map(parseSnapshot).unwrapOr(null);
  if (snapshot === null) {
    return discard(storage);
  }
  const age = now - snapshot.savedAt;
  if (age < 0 || age >= SNAPSHOT_MAX_AGE_MS || !isResumable(snapshot)) {
    return discard(storage);
  }
  return {
    product: {
      ...initialProductState,
      selectedProductId: snapshot.productId,
      quantity: snapshot.quantity,
    },
    checkout: {
      ...initialCheckoutState,
      step: snapshot.step === 3 ? 2 : snapshot.step,
      customer: snapshot.customer,
      delivery: snapshot.delivery,
      cardSummary: snapshot.cardSummary,
    },
    transaction: { ...initialTransactionState, id: snapshot.transactionId },
  };
}
