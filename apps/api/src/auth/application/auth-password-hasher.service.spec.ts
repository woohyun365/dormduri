import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthPasswordHasher } from './auth-password-hasher.service.js';
import { PasswordHashCapacityUnavailableError } from '../credentials/password-hashing/password-hash-admission.service.js';
import {
  AUTH_LOGIN_CANONICAL_DUMMY_HASH,
  hashPassword,
} from '../credentials/password-hashing/password-hash.js';

vi.mock('../credentials/password-hashing/password-hash.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../credentials/password-hashing/password-hash.js')>()),
  hashPassword: vi.fn(),
}));

describe('AuthPasswordHasher', () => {
  const hasher = new AuthPasswordHasher();

  beforeEach(() => {
    vi.mocked(hashPassword).mockReset();
  });

  it('signup hashing uses the bounded signup admission operation', async () => {
    vi.mocked(hashPassword).mockResolvedValue('encoded-hash');

    await expect(hasher.hashSignupPassword('candidate')).resolves.toBe('encoded-hash');

    expect(hashPassword).toHaveBeenCalledWith('candidate', 'signup_hash');
  });

  it('preserves hash failures for the caller boundary', async () => {
    const capacityFailure = new PasswordHashCapacityUnavailableError(3);
    vi.mocked(hashPassword).mockRejectedValue(capacityFailure);

    await expect(hasher.hashSignupPassword('candidate')).rejects.toBe(capacityFailure);
  });

  it('reads Retry-After only from password hash capacity rejections', () => {
    expect(
      hasher.capacityUnavailableRetryAfterSeconds(new PasswordHashCapacityUnavailableError(7)),
    ).toBe(7);
    expect(hasher.capacityUnavailableRetryAfterSeconds(new Error('argon2 failed'))).toBeNull();
    expect(hasher.capacityUnavailableRetryAfterSeconds(undefined)).toBeNull();
  });

  it('accepts only an argon2id hash with the current Auth parameters', async () => {
    const hash = await hasher.hashOperatorPassword('a-strong-random-password');
    if (hash === null) throw new Error('expected a hash');

    expect(hasher.isCurrentParameterHash(hash)).toBe(true);
    expect(hasher.isCurrentParameterHash(AUTH_LOGIN_CANONICAL_DUMMY_HASH)).toBe(true);
    for (const other of [
      AUTH_LOGIN_CANONICAL_DUMMY_HASH.replace('m=19456', 'm=65536'),
      AUTH_LOGIN_CANONICAL_DUMMY_HASH.replace('t=2', 't=3'),
      AUTH_LOGIN_CANONICAL_DUMMY_HASH.replace('$argon2id$', '$argon2i$'),
      AUTH_LOGIN_CANONICAL_DUMMY_HASH.replace('v=19', 'v=16'),
      `${AUTH_LOGIN_CANONICAL_DUMMY_HASH}A`,
      `${AUTH_LOGIN_CANONICAL_DUMMY_HASH}\n`,
      'a-strong-random-password',
      '',
    ]) {
      expect(hasher.isCurrentParameterHash(other)).toBe(false);
    }
    expect(hashPassword).not.toHaveBeenCalled();
  });

  it('does not hash an operator password longer than Auth takes at login', async () => {
    await expect(hasher.hashOperatorPassword('x'.repeat(129))).resolves.toBeNull();
    await expect(hasher.hashOperatorPassword('x'.repeat(128))).resolves.toMatch(/^\$argon2id\$/);
  });

  it.each([
    ['a space', 'Q7m!x2Lp9 vR4tZ8kW1n0'],
    ['a tab', 'Q7m!x2Lp9\tvR4tZ8kW1n0'],
    ['a non-ASCII letter', 'Q7m!x2Lp9#vR4tZ8kW1n가'],
  ])(
    'does not hash an operator password with %s, which change-password refuses',
    async (_name, password) => {
      await expect(hasher.hashOperatorPassword(password)).resolves.toBeNull();
    },
  );
});
