import { loadConfig } from './config';

const PAYMENT_API_URL = 'https://payment.example.test';
const PAYMENT_PUBLIC_KEY = 'pub_test_fake';

type ViteEnvGlobal = { __VITE_ENV__?: Record<string, string> };

// The Jest transformer rewrites `import.meta.env` to this global when no source is passed.
function setViteEnv(values: Record<string, string> | undefined): void {
  (globalThis as ViteEnvGlobal).__VITE_ENV__ = values;
}

describe('loadConfig', () => {
  afterEach(() => {
    setViteEnv(undefined);
  });

  it('returns an error naming VITE_PAYMENT_API_URL when it is missing', () => {
    const result = loadConfig({ VITE_PAYMENT_PUBLIC_KEY: PAYMENT_PUBLIC_KEY });

    expect(result.isErr()).toBe(true);
    expect(result._unsafeUnwrapErr()).toEqual({
      kind: 'missing-env',
      name: 'VITE_PAYMENT_API_URL',
    });
  });

  it('returns an error naming VITE_PAYMENT_PUBLIC_KEY when it is missing', () => {
    const result = loadConfig({ VITE_PAYMENT_API_URL: PAYMENT_API_URL });

    expect(result.isErr()).toBe(true);
    expect(result._unsafeUnwrapErr()).toEqual({
      kind: 'missing-env',
      name: 'VITE_PAYMENT_PUBLIC_KEY',
    });
  });

  it('treats a blank payment variable as missing', () => {
    const result = loadConfig({
      VITE_PAYMENT_API_URL: PAYMENT_API_URL,
      VITE_PAYMENT_PUBLIC_KEY: '',
    });

    expect(result._unsafeUnwrapErr()).toEqual({
      kind: 'missing-env',
      name: 'VITE_PAYMENT_PUBLIC_KEY',
    });
  });

  it('returns the full config when all variables are present', () => {
    const result = loadConfig({
      VITE_API_BASE: '/custom/api',
      VITE_PAYMENT_API_URL: PAYMENT_API_URL,
      VITE_PAYMENT_PUBLIC_KEY: PAYMENT_PUBLIC_KEY,
    });

    expect(result._unsafeUnwrap()).toEqual({
      apiBase: '/custom/api',
      paymentApiUrl: PAYMENT_API_URL,
      paymentPublicKey: PAYMENT_PUBLIC_KEY,
    });
  });

  it('defaults VITE_API_BASE to /api/v1 when it is not set', () => {
    const result = loadConfig({
      VITE_PAYMENT_API_URL: PAYMENT_API_URL,
      VITE_PAYMENT_PUBLIC_KEY: PAYMENT_PUBLIC_KEY,
    });

    expect(result._unsafeUnwrap().apiBase).toBe('/api/v1');
  });

  it('defaults VITE_API_BASE to /api/v1 when it is blank', () => {
    const result = loadConfig({
      VITE_API_BASE: '',
      VITE_PAYMENT_API_URL: PAYMENT_API_URL,
      VITE_PAYMENT_PUBLIC_KEY: PAYMENT_PUBLIC_KEY,
    });

    expect(result._unsafeUnwrap().apiBase).toBe('/api/v1');
  });

  it('reads the Vite environment when no source is passed', () => {
    setViteEnv({
      VITE_PAYMENT_API_URL: PAYMENT_API_URL,
      VITE_PAYMENT_PUBLIC_KEY: PAYMENT_PUBLIC_KEY,
    });

    expect(loadConfig()._unsafeUnwrap()).toEqual({
      apiBase: '/api/v1',
      paymentApiUrl: PAYMENT_API_URL,
      paymentPublicKey: PAYMENT_PUBLIC_KEY,
    });
  });

  it('returns an error from the Vite environment when no source is passed and a variable is missing', () => {
    setViteEnv({ VITE_PAYMENT_PUBLIC_KEY: PAYMENT_PUBLIC_KEY });

    expect(loadConfig()._unsafeUnwrapErr()).toEqual({
      kind: 'missing-env',
      name: 'VITE_PAYMENT_API_URL',
    });
  });
});
