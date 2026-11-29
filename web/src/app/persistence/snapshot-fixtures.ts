import type { PersistedSnapshotV1 } from './storage-schema';

// Shared by the persistence tests. Values are obviously fake.
export const NOW = 1_800_000_000_000;

export function buildSnapshot(overrides: Partial<PersistedSnapshotV1> = {}): PersistedSnapshotV1 {
  return {
    version: 1,
    step: 2,
    productId: 'prod_test_fake',
    quantity: 2,
    customer: {
      fullName: 'Ana Perez',
      email: 'ana@example.test',
      phone: '3001234567',
      documentType: 'CC',
      documentNumber: '1234567',
    },
    delivery: {
      recipientName: 'Ana Perez',
      phone: '3001234567',
      addressLine1: 'Calle 1 # 2-3',
      city: 'Bogotá',
      department: 'Bogotá D.C.',
    },
    cardSummary: null,
    transactionId: null,
    savedAt: NOW - 1000,
    ...overrides,
  };
}

export interface MemoryStorage extends Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  readonly entries: Map<string, string>;
}

// A storage backed by a Map, with spies so tests can assert which keys were touched.
export function createMemoryStorage(initial: Record<string, string> = {}): MemoryStorage {
  const entries = new Map(Object.entries(initial));
  return {
    entries,
    getItem: jest.fn((key: string) => entries.get(key) ?? null),
    setItem: jest.fn((key: string, value: string) => {
      entries.set(key, value);
    }),
    removeItem: jest.fn((key: string) => {
      entries.delete(key);
    }),
  };
}
