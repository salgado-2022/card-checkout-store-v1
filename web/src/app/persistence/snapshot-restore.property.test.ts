import fc from 'fast-check';
import { restoreSnapshot } from './restore-snapshot';
import { createMemoryStorage } from './snapshot-fixtures';
import {
  CHECKOUT_STORAGE_KEY,
  SNAPSHOT_MAX_AGE_MS,
  type PersistedSnapshotV1,
} from './storage-schema';

// Feature: checkout-web, Property 15: Restoring a snapshot never produces step 3, and a stale snapshot is always discarded

const text = fc.string({ maxLength: 50 });
const nonEmpty = fc.string({ minLength: 1, maxLength: 30 });

// Everything except the step, ids and savedAt, which each test sets on its own.
const content = fc.record({
  quantity: fc.integer({ min: 1, max: 5 }),
  customer: fc.record({
    fullName: text,
    email: text,
    phone: text,
    documentType: fc.constantFrom('CC' as const, 'CE' as const, 'NIT' as const, 'PP' as const),
    documentNumber: text,
  }),
  delivery: fc.record(
    {
      recipientName: text,
      phone: text,
      addressLine1: text,
      addressLine2: text,
      city: text,
      department: text,
      postalCode: text,
    },
    { requiredKeys: ['recipientName', 'phone', 'addressLine1', 'city', 'department'] },
  ),
  cardSummary: fc.option(
    fc.record({
      brand: fc.constantFrom('VISA' as const, 'MASTERCARD' as const),
      lastFour: fc.stringMatching(/^[0-9]{4}$/),
    }),
    { nil: null },
  ),
});

const step = fc.constantFrom<PersistedSnapshotV1['step']>(1, 2, 3, 4);

// Step 4 always carries a transaction id and steps 2 and 3 always carry a product id.
const coherentSnapshot = (savedAt: number) =>
  fc
    .tuple(content, step, fc.option(nonEmpty, { nil: null }), fc.option(nonEmpty, { nil: null }))
    .map(([rest, chosenStep, productId, transactionId]): PersistedSnapshotV1 => ({
      version: 1,
      step: chosenStep,
      productId: chosenStep === 2 || chosenStep === 3 ? (productId ?? 'prod_test_fake') : productId,
      transactionId: chosenStep === 4 ? (transactionId ?? 'txn_test_fake') : transactionId,
      savedAt,
      ...rest,
    }));

// Any content at all, coherent or not.
const anySnapshot = (savedAt: number) =>
  fc
    .tuple(content, step, fc.option(nonEmpty, { nil: null }), fc.option(nonEmpty, { nil: null }))
    .map(([rest, chosenStep, productId, transactionId]): PersistedSnapshotV1 => ({
      version: 1,
      step: chosenStep,
      productId,
      transactionId,
      savedAt,
      ...rest,
    }));

const storedWith = (snapshot: PersistedSnapshotV1) =>
  createMemoryStorage({ [CHECKOUT_STORAGE_KEY]: JSON.stringify(snapshot) });

const savedAtArb = fc.integer({ min: 0, max: 4_000_000_000_000 });

// A snapshot plus the "now" that makes it `age` old.
const aged = (
  age: fc.Arbitrary<number>,
  build: (savedAt: number) => fc.Arbitrary<PersistedSnapshotV1>,
) =>
  fc
    .tuple(savedAtArb, age)
    .chain(([savedAt, ageInMs]) =>
      build(savedAt).map((snapshot) => ({ snapshot, now: savedAt + ageInMs })),
    );

describe('Property 15: snapshot restore', () => {
  it('never produces step 3 and restores a coherent snapshot younger than 24 hours', () => {
    fc.assert(
      fc.property(
        aged(fc.integer({ min: 0, max: SNAPSHOT_MAX_AGE_MS - 1 }), coherentSnapshot),
        ({ snapshot, now }) => {
          const storage = storedWith(snapshot);
          const state = restoreSnapshot(storage, now);

          expect(state).toBeDefined();
          expect(state?.checkout.step).toBe(snapshot.step === 3 ? 2 : snapshot.step);
          expect(state?.checkout.step).not.toBe(3);
          expect(state?.product.selectedProductId).toBe(snapshot.productId);
          expect(state?.transaction.id).toBe(snapshot.transactionId);
          expect(storage.entries.has(CHECKOUT_STORAGE_KEY)).toBe(true);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('discards and removes any snapshot aged 24 hours or more, whatever its content', () => {
    fc.assert(
      fc.property(
        aged(
          fc.integer({ min: SNAPSHOT_MAX_AGE_MS, max: SNAPSHOT_MAX_AGE_MS * 1000 }),
          anySnapshot,
        ),
        ({ snapshot, now }) => {
          const storage = storedWith(snapshot);

          expect(restoreSnapshot(storage, now)).toBeUndefined();
          expect(storage.entries.has(CHECKOUT_STORAGE_KEY)).toBe(false);
        },
      ),
      { numRuns: 200 },
    );
  });
});
