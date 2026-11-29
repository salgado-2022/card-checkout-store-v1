import { err, ok, Result } from 'neverthrow';
import { getEnv, type EnvSource } from '../shared/api/env';

export interface AppConfig {
  readonly apiBase: string;
  readonly paymentApiUrl: string;
  readonly paymentPublicKey: string;
}

export type ConfigError = {
  kind: 'missing-env';
  name: 'VITE_PAYMENT_API_URL' | 'VITE_PAYMENT_PUBLIC_KEY';
};

// Reads the public variables once and fails closed when a payment variable is blank.
// VITE_API_BASE falls back to '/api/v1', the same default apiRequest uses. The payment
// variables have no safe default.
export function loadConfig(source?: EnvSource): Result<AppConfig, ConfigError> {
  const paymentApiUrl = getEnv('VITE_PAYMENT_API_URL', source);
  if (!paymentApiUrl) {
    return err({ kind: 'missing-env', name: 'VITE_PAYMENT_API_URL' });
  }

  const paymentPublicKey = getEnv('VITE_PAYMENT_PUBLIC_KEY', source);
  if (!paymentPublicKey) {
    return err({ kind: 'missing-env', name: 'VITE_PAYMENT_PUBLIC_KEY' });
  }

  return ok({
    apiBase: getEnv('VITE_API_BASE', source) || '/api/v1',
    paymentApiUrl,
    paymentPublicKey,
  });
}
