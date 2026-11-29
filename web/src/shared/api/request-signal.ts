// Upper bound for one outbound request to the API or to the payment host.
export const REQUEST_TIMEOUT_MS = 15_000;

// Returns one signal that aborts when the timeout expires or when `signal` aborts, whichever
// comes first. `AbortSignal.any` is used when the browser has it. Older Safari versions get a
// small fallback that forwards each abort to a new controller.
export function withRequestTimeout(signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  if (signal === undefined) {
    return timeout;
  }
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([timeout, signal]);
  }
  const controller = new AbortController();
  for (const source of [timeout, signal]) {
    if (source.aborted) {
      controller.abort(source.reason);
      break;
    }
    source.addEventListener('abort', () => controller.abort(source.reason), { once: true });
  }
  return controller.signal;
}
