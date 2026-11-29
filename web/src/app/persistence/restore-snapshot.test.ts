import { restoreSnapshot } from './restore-snapshot';
import { buildSnapshot, createMemoryStorage, NOW } from './snapshot-fixtures';
import {
  CHECKOUT_STORAGE_KEY,
  SNAPSHOT_MAX_AGE_MS,
  type PersistedSnapshotV1,
} from './storage-schema';

function storageWith(value: unknown) {
  return createMemoryStorage({
    [CHECKOUT_STORAGE_KEY]: typeof value === 'string' ? value : JSON.stringify(value),
  });
}

describe('restoreSnapshot', () => {
  it('returns undefined without touching anything when the entry is missing', () => {
    const storage = createMemoryStorage();
    expect(restoreSnapshot(storage, NOW)).toBeUndefined();
    expect(storage.removeItem).not.toHaveBeenCalled();
  });

  it('returns undefined when there is no storage', () => {
    expect(restoreSnapshot(null, NOW)).toBeUndefined();
  });

  it('discards malformed JSON', () => {
    const storage = storageWith('{not json');
    expect(restoreSnapshot(storage, NOW)).toBeUndefined();
    expect(storage.removeItem).toHaveBeenCalledWith(CHECKOUT_STORAGE_KEY);
    expect(storage.entries.size).toBe(0);
  });

  it('discards an entry that fails the schema', () => {
    const storage = storageWith({ ...buildSnapshot(), quantity: 99 });
    expect(restoreSnapshot(storage, NOW)).toBeUndefined();
    expect(storage.entries.size).toBe(0);
  });

  it('discards an entry with an unknown extra key', () => {
    const storage = storageWith({ ...buildSnapshot(), extra: true });
    expect(restoreSnapshot(storage, NOW)).toBeUndefined();
    expect(storage.entries.size).toBe(0);
  });

  it('discards an entry aged exactly 24 hours', () => {
    const storage = storageWith(buildSnapshot({ savedAt: NOW - SNAPSHOT_MAX_AGE_MS }));
    expect(restoreSnapshot(storage, NOW)).toBeUndefined();
    expect(storage.entries.size).toBe(0);
  });

  it('keeps an entry aged one millisecond under 24 hours', () => {
    const storage = storageWith(buildSnapshot({ savedAt: NOW - SNAPSHOT_MAX_AGE_MS + 1 }));
    expect(restoreSnapshot(storage, NOW)).toBeDefined();
    expect(storage.removeItem).not.toHaveBeenCalled();
  });

  it('discards an entry saved in the future', () => {
    const storage = storageWith(buildSnapshot({ savedAt: NOW + 1 }));
    expect(restoreSnapshot(storage, NOW)).toBeUndefined();
    expect(storage.entries.size).toBe(0);
  });

  it('discards step 4 without a transaction id', () => {
    const storage = storageWith(buildSnapshot({ step: 4, transactionId: null }));
    expect(restoreSnapshot(storage, NOW)).toBeUndefined();
    expect(storage.entries.size).toBe(0);
  });

  it.each([2, 3] as const)('discards step %i without a product id', (step) => {
    const storage = storageWith(buildSnapshot({ step, productId: null }));
    expect(restoreSnapshot(storage, NOW)).toBeUndefined();
    expect(storage.entries.size).toBe(0);
  });

  it('restores step 1 even without a product', () => {
    const state = restoreSnapshot(storageWith(buildSnapshot({ step: 1, productId: null })), NOW);
    expect(state?.checkout.step).toBe(1);
    expect(state?.product.selectedProductId).toBeNull();
  });

  it.each([
    [1, 1],
    [2, 2],
    [3, 2],
  ] as const)('maps stored step %i to step %i', (stored, expected) => {
    const state = restoreSnapshot(storageWith(buildSnapshot({ step: stored })), NOW);
    expect(state?.checkout.step).toBe(expected);
  });

  it('restores step 4 with the transaction id and card summary', () => {
    const snapshot: PersistedSnapshotV1 = buildSnapshot({
      step: 4,
      transactionId: 'txn_test_fake',
      cardSummary: { brand: 'VISA', lastFour: '4242' },
    });
    const state = restoreSnapshot(storageWith(snapshot), NOW);
    expect(state?.checkout.step).toBe(4);
    expect(state?.checkout.cardSummary).toEqual({ brand: 'VISA', lastFour: '4242' });
    expect(state?.transaction.id).toBe('txn_test_fake');
    expect(state?.transaction.pollState).toBe('idle');
  });

  it('builds the preloaded state from the snapshot and keeps every in-memory field empty', () => {
    const snapshot = buildSnapshot({ quantity: 3 });
    const state = restoreSnapshot(storageWith(snapshot), NOW);
    expect(state?.product).toMatchObject({
      items: [],
      status: 'idle',
      selectedProductId: 'prod_test_fake',
      quantity: 3,
    });
    expect(state?.checkout).toMatchObject({
      customer: snapshot.customer,
      delivery: snapshot.delivery,
      cardToken: null,
      acceptanceTokens: null,
      fees: null,
      customerId: null,
    });
    expect(state?.transaction.attempt).toBeNull();
  });

  it('reads only the key checkout:v1', () => {
    const storage = storageWith(buildSnapshot());
    restoreSnapshot(storage, NOW);
    expect(storage.getItem).toHaveBeenCalledTimes(1);
    expect(storage.getItem).toHaveBeenCalledWith('checkout:v1');
  });

  it('starts fresh when getItem throws', () => {
    const storage = createMemoryStorage();
    (storage.getItem as jest.Mock).mockImplementation(() => {
      throw new Error('denied');
    });
    expect(restoreSnapshot(storage, NOW)).toBeUndefined();
  });

  it('still starts fresh when removeItem throws while discarding', () => {
    const storage = storageWith('{not json');
    (storage.removeItem as jest.Mock).mockImplementation(() => {
      throw new Error('denied');
    });
    expect(restoreSnapshot(storage, NOW)).toBeUndefined();
  });
});
