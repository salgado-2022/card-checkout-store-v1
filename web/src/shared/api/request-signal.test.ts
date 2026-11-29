/**
 * @jest-environment node
 */
import { REQUEST_TIMEOUT_MS, withRequestTimeout } from './request-signal';

// Lets a test remove AbortSignal.any to exercise the fallback branch.
type MutableAbortSignal = { any?: typeof AbortSignal.any };

afterEach(() => {
  jest.restoreAllMocks();
});

describe('withRequestTimeout', () => {
  it('uses a timeout of 15 seconds', () => {
    const timeoutSpy = jest.spyOn(AbortSignal, 'timeout');

    withRequestTimeout();

    expect(REQUEST_TIMEOUT_MS).toBe(15_000);
    expect(timeoutSpy).toHaveBeenCalledWith(15_000);
  });

  it('returns a signal that is not aborted when no caller signal is given', () => {
    expect(withRequestTimeout().aborted).toBe(false);
  });

  it('aborts when the caller signal aborts, through AbortSignal.any', () => {
    const caller = new AbortController();
    const combined = withRequestTimeout(caller.signal);

    caller.abort();

    expect(combined.aborted).toBe(true);
  });

  it('aborts when the timeout signal aborts, through AbortSignal.any', () => {
    const timeoutSignal = AbortSignal.abort(new DOMException('timed out', 'TimeoutError'));
    jest.spyOn(AbortSignal, 'timeout').mockReturnValue(timeoutSignal);

    const combined = withRequestTimeout(new AbortController().signal);

    expect(combined.aborted).toBe(true);
    expect(combined.reason).toBe(timeoutSignal.reason);
  });

  describe('without AbortSignal.any', () => {
    let original: typeof AbortSignal.any;

    beforeEach(() => {
      const target = AbortSignal as unknown as MutableAbortSignal;
      original = AbortSignal.any;
      target.any = undefined;
    });

    afterEach(() => {
      (AbortSignal as unknown as MutableAbortSignal).any = original;
    });

    it('forwards a later caller abort to the returned signal', () => {
      const caller = new AbortController();
      const combined = withRequestTimeout(caller.signal);
      expect(combined.aborted).toBe(false);

      caller.abort();

      expect(combined.aborted).toBe(true);
    });

    it('starts aborted when the caller signal is already aborted', () => {
      const caller = AbortSignal.abort(new DOMException('cancelled', 'AbortError'));

      const combined = withRequestTimeout(caller);

      expect(combined.aborted).toBe(true);
      expect(combined.reason).toBe(caller.reason);
    });

    it('starts aborted when the timeout signal is already aborted', () => {
      const timeoutSignal = AbortSignal.abort(new DOMException('timed out', 'TimeoutError'));
      jest.spyOn(AbortSignal, 'timeout').mockReturnValue(timeoutSignal);

      const combined = withRequestTimeout(new AbortController().signal);

      expect(combined.aborted).toBe(true);
    });

    it('returns the timeout signal alone when no caller signal is given', () => {
      expect(withRequestTimeout().aborted).toBe(false);
    });
  });
});
