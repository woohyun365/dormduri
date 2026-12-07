import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthPasswordHasher } from './auth-password-hasher.service.js';
import { PasswordHashCapacityUnavailableError } from '../credentials/password-hashing/password-hash-admission.service.js';
import { hashPassword } from '../credentials/password-hashing/password-hash.js';

vi.mock('../credentials/password-hashing/password-hash.js', () => ({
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
});
