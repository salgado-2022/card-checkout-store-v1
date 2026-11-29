import { initialTransactionState, type TransactionState } from '../transaction-slice';
import { GENERIC_REASON_MESSAGE, statusMessage, statusViewKind } from './status-view';

const withState = (overrides: Partial<TransactionState>): TransactionState => ({
  ...initialTransactionState,
  ...overrides,
});

describe('statusViewKind', () => {
  it('shows processing for a stored id that has no final status', () => {
    expect(statusViewKind(withState({ id: 'txn-test-1' }))).toBe('processing');
    expect(statusViewKind(withState({ id: 'txn-test-1', status: 'PENDING' }))).toBe('processing');
  });

  it('maps every final status to its variant', () => {
    expect(statusViewKind(withState({ id: 'a', status: 'APPROVED' }))).toBe('approved');
    expect(statusViewKind(withState({ id: 'a', status: 'DECLINED' }))).toBe('declined');
    expect(statusViewKind(withState({ id: 'a', status: 'VOIDED' }))).toBe('voided');
    expect(statusViewKind(withState({ id: 'a', status: 'ERROR' }))).toBe('error');
  });

  it('shows the unavailable variant for not-found even while the status is PENDING', () => {
    expect(statusViewKind(withState({ id: 'a', status: 'PENDING', pollState: 'not-found' }))).toBe(
      'unavailable',
    );
  });

  it('shows stuck with an id or with a stored attempt, and unavailable with neither', () => {
    const attempt = { key: 'idem-test-1', body: {} as never };
    expect(statusViewKind(withState({ id: 'a', pollState: 'stuck' }))).toBe('stuck');
    expect(statusViewKind(withState({ attempt, pollState: 'stuck' }))).toBe('stuck');
    expect(statusViewKind(withState({ pollState: 'stuck' }))).toBe('unavailable');
  });

  it('shows unavailable when there is no transaction at all', () => {
    expect(statusViewKind(initialTransactionState)).toBe('unavailable');
  });
});

describe('statusMessage', () => {
  it('uses the variant message when there is no reason or the reason is empty', () => {
    expect(statusMessage('declined', null)).toContain('rechazado');
    expect(statusMessage('error', '')).toContain('No pudimos procesar');
  });

  it('uses the generic message for any reason that is not one of the two known codes', () => {
    expect(statusMessage('declined', 'Fondos insuficientes')).toBe(GENERIC_REASON_MESSAGE);
    expect(statusMessage('error', 'toString')).toBe(GENERIC_REASON_MESSAGE);
  });

  it('ignores the reason on variants that are not a final failure', () => {
    expect(statusMessage('approved', 'AMOUNT_MISMATCH')).toContain('Gracias');
    expect(statusMessage('processing', 'AMOUNT_MISMATCH')).toContain('confirmando');
  });
});
