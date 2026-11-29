import { err, ok, type Result } from 'neverthrow';
import fc from 'fast-check';
import type { ApiError } from '../../shared/api/client';
import type { TransactionDetailResponse, TransactionStatus } from '../../shared/api/types';
import { MAX_POLLS, nextPollOutcome, type PollDecision } from './transaction-thunks';

const RUNS = 100;
const FINAL_STATUSES: readonly TransactionStatus[] = ['APPROVED', 'DECLINED', 'VOIDED', 'ERROR'];

type PollResult = Result<TransactionDetailResponse, ApiError>;
type Kind = 'network' | 'server-error' | 'too-many-requests' | 'pending' | 'final' | 'not-found';

interface Step {
  readonly kind: Kind;
  readonly result: PollResult;
}

function detail(status: TransactionStatus): TransactionDetailResponse {
  return {
    id: 'txn-test-1',
    reference: 'ORD-TEST-1',
    status,
    amounts: {
      currency: 'COP',
      subtotalInCents: 24_000_000,
      baseFeeInCents: 300_000,
      deliveryFeeInCents: 800_000,
      totalInCents: 25_100_000,
    },
    deliveryId: 'dlv-test-1',
    card: { brand: 'VISA', lastFour: '4242' },
    productId: 'prd-test-1',
    quantity: 1,
    installments: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function envelope(status: number, code: string): ApiError {
  return { kind: 'http', status, body: { statusCode: status, code, message: 'x', details: [] } };
}

const stepArbitrary: fc.Arbitrary<Step> = fc.oneof(
  fc.constant<Step>({ kind: 'network', result: err({ kind: 'network' }) }),
  fc.integer({ min: 500, max: 599 }).map<Step>((status) => ({
    kind: 'server-error',
    result: err(envelope(status, 'INTERNAL_ERROR')),
  })),
  fc.constant<Step>({
    kind: 'too-many-requests',
    result: err(envelope(429, 'TOO_MANY_REQUESTS')),
  }),
  fc.constant<Step>({ kind: 'pending', result: ok(detail('PENDING')) }),
  fc
    .constantFrom(...FINAL_STATUSES)
    .map<Step>((status) => ({ kind: 'final', result: ok(detail(status)) })),
  fc.constant<Step>({
    kind: 'not-found',
    result: err(envelope(404, 'TRANSACTION_NOT_FOUND')),
  }),
);

// Mostly transient results, so that sequences often reach the 30th poll.
const transientArbitrary: fc.Arbitrary<Step> = fc.oneof(
  { arbitrary: stepArbitrary, weight: 1 },
  { arbitrary: fc.constant<Step>({ kind: 'pending', result: ok(detail('PENDING')) }), weight: 4 },
  {
    arbitrary: fc.constant<Step>({
      kind: 'too-many-requests',
      result: err(envelope(429, 'TOO_MANY_REQUESTS')),
    }),
    weight: 2,
  },
);

const isTerminalStep = (step: Step): boolean => step.kind === 'final' || step.kind === 'not-found';

interface Run {
  readonly decisions: readonly PollDecision[];
}

// What the poll loop does: feed results in order until the reducer stops asking for more.
function drive(steps: readonly Step[]): Run {
  const decisions: PollDecision[] = [];
  for (const step of steps) {
    const decision = nextPollOutcome(step.result, decisions.length);
    decisions.push(decision);
    if (decision.kind !== 'continue') {
      break;
    }
  }
  return { decisions };
}

// Feature: checkout-web, Property 13: The poll-outcome reducer always terminates within 30 ticks and classifies correctly
describe('Property 13: poll-outcome reducer', () => {
  it('stops within 30 ticks and classifies the first terminal result', () => {
    fc.assert(
      fc.property(
        fc.array(transientArbitrary, { minLength: MAX_POLLS, maxLength: MAX_POLLS + 15 }),
        (steps) => {
          const { decisions } = drive(steps);
          const last = decisions[decisions.length - 1];
          const terminalIndex = steps.findIndex(isTerminalStep);
          const endsEarly = terminalIndex !== -1 && terminalIndex < MAX_POLLS;

          expect(decisions.length).toBeLessThanOrEqual(MAX_POLLS);
          expect(last.kind).not.toBe('continue');
          if (!endsEarly) {
            expect(decisions).toHaveLength(MAX_POLLS);
            expect(last.kind).toBe('stuck');
            return;
          }
          expect(decisions).toHaveLength(terminalIndex + 1);
          expect(last.kind).toBe(steps[terminalIndex].kind === 'final' ? 'final' : 'not-found');
        },
      ),
      { numRuns: RUNS },
    );
  });

  it('continues on every transient result before the 30th, including 429, network and 5xx', () => {
    fc.assert(
      fc.property(
        fc.array(
          stepArbitrary.filter((step) => !isTerminalStep(step)),
          { minLength: 1, maxLength: MAX_POLLS - 1 },
        ),
        (steps) => {
          const { decisions } = drive(steps);
          expect(decisions).toHaveLength(steps.length);
          expect(decisions.every((decision) => decision.kind === 'continue')).toBe(true);
        },
      ),
      { numRuns: RUNS },
    );
  });

  it('keeps the detail of a PENDING result and drops it for a failed poll', () => {
    fc.assert(
      fc.property(stepArbitrary, fc.integer({ min: 0, max: MAX_POLLS - 1 }), (step, pollsSoFar) => {
        const decision = nextPollOutcome(step.result, pollsSoFar);
        if (step.kind === 'pending') {
          expect(decision).toMatchObject({ detail: { status: 'PENDING' } });
        } else if (step.kind === 'final') {
          expect(decision).toMatchObject({ kind: 'final', detail: { status: expect.any(String) } });
        } else {
          expect(decision).not.toHaveProperty('detail');
        }
      }),
      { numRuns: RUNS },
    );
  });

  it('classifies a 404 with any other code as a transient failure', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(
          'ROUTE_NOT_FOUND',
          'PRODUCT_NOT_FOUND',
          'FORBIDDEN_ORIGIN',
          'INTERNAL_ERROR',
        ),
        fc.constantFrom(403, 404, 500),
        fc.integer({ min: 0, max: MAX_POLLS - 2 }),
        (code, status, pollsSoFar) => {
          const decision = nextPollOutcome(err(envelope(status, code)), pollsSoFar);
          expect(decision).toEqual({ kind: 'continue' });
        },
      ),
      { numRuns: RUNS },
    );
  });
});
