import { generateIdempotencyKey } from './idempotency-key';

const KEY_RULE = /^[A-Za-z0-9._-]{8,128}$/;

describe('generateIdempotencyKey', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('returns the value of crypto.randomUUID', () => {
    const randomUUID = jest
      .spyOn(globalThis.crypto, 'randomUUID')
      .mockReturnValue('123e4567-e89b-42d3-a456-426614174000');

    expect(generateIdempotencyKey()).toBe('123e4567-e89b-42d3-a456-426614174000');
    expect(randomUUID).toHaveBeenCalledTimes(1);
  });

  it('returns a value the API accepts as Idempotency-Key', () => {
    expect(generateIdempotencyKey()).toMatch(KEY_RULE);
  });

  it('returns a different value on each call', () => {
    expect(generateIdempotencyKey()).not.toBe(generateIdempotencyKey());
  });
});
