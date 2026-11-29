import { err, ok, Result } from 'neverthrow';
import { getEnv, type EnvSource, type PublicEnvName } from '../shared/api/env';

export interface AppConfig {
  readonly apiBase: string;
  readonly paymentApiUrl: string;
  readonly paymentPublicKey: string;
}

export type ConfigError =
  | { kind: 'missing-env'; name: 'VITE_PAYMENT_API_URL' | 'VITE_PAYMENT_PUBLIC_KEY' }
  | { kind: 'invalid-env'; name: 'VITE_PAYMENT_API_URL' };

// Default for VITE_API_BASE when it is missing or blank. The payment variables have no safe default.
const DEFAULT_API_BASE = '/api/v1';

// Returns the trimmed value, or undefined when the variable is missing or only has spaces.
function readNonBlank(name: PublicEnvName, source?: EnvSource): string | undefined {
  const value = getEnv(name, source)?.trim();
  return value ? value : undefined;
}

// The payment URL must be an absolute https URL without credentials, query or fragment. Anything
// else fails closed.
function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      url.username === '' &&
      url.password === '' &&
      url.search === '' &&
      url.hash === ''
    );
  } catch {
    return false;
  }
}

// Trailing slashes are dropped so that `${paymentApiUrl}/tokens/cards` never builds a `//` path.
function withoutTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '');
}

// Reads the public variables once and fails closed when a payment variable is blank or invalid.
// VITE_API_BASE falls back to '/api/v1' when it is missing or blank, the same default apiRequest uses.
export function loadConfig(source?: EnvSource): Result<AppConfig, ConfigError> {
  const rawPaymentApiUrl = readNonBlank('VITE_PAYMENT_API_URL', source);
  if (rawPaymentApiUrl === undefined) {
    return err({ kind: 'missing-env', name: 'VITE_PAYMENT_API_URL' });
  }
  if (!isHttpsUrl(rawPaymentApiUrl)) {
    return err({ kind: 'invalid-env', name: 'VITE_PAYMENT_API_URL' });
  }
  const paymentApiUrl = withoutTrailingSlash(rawPaymentApiUrl);

  const paymentPublicKey = readNonBlank('VITE_PAYMENT_PUBLIC_KEY', source);
  if (paymentPublicKey === undefined) {
    return err({ kind: 'missing-env', name: 'VITE_PAYMENT_PUBLIC_KEY' });
  }

  return ok({
    apiBase: readNonBlank('VITE_API_BASE', source) ?? DEFAULT_API_BASE,
    paymentApiUrl,
    paymentPublicKey,
  });
}
