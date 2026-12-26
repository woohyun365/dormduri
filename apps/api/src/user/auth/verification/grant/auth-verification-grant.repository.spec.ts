import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createVerificationGrant, hashVerificationGrant } from './auth-verification-grant.js';
import { AuthVerificationGrantRepository } from './auth-verification-grant.repository.js';

describe('AuthVerificationGrantRepository', () => {
  const prisma = {
    getDatabaseNow: vi.fn(),
    verificationCode: { findUnique: vi.fn() },
  };
  const repository = new AuthVerificationGrantRepository(prisma as never);

  beforeEach(() => {
    vi.clearAllMocks();
    prisma.getDatabaseNow.mockResolvedValue(new Date('2026-04-23T00:00:00.000Z'));
  });

  it('grant hash를 constant-time 비교하고 purpose와 만료를 검증한다', async () => {
    const grant = createVerificationGrant('code-1');
    prisma.verificationCode.findUnique.mockResolvedValue({
      id: 'code-1',
      subjectKey: 'v1:subject',
      purpose: 'SIGNUP',
      eligibleUserId: null,
      grantTokenHash: hashVerificationGrant(grant),
      grantExpiresAt: new Date('2026-04-23T00:15:00.000Z'),
      verifiedAt: new Date('2026-04-23T00:00:00.000Z'),
      consumedAt: null,
    });

    await expect(repository.resolve(grant, 'SIGNUP')).resolves.toMatchObject({
      id: 'code-1',
      subjectKey: 'v1:subject',
      purpose: 'SIGNUP',
      tokenHash: hashVerificationGrant(grant),
    });
    await expect(repository.resolve(grant, 'RESET_PASSWORD')).resolves.toBeNull();
    await expect(
      repository.resolve(createVerificationGrant('code-1'), 'SIGNUP'),
    ).resolves.toBeNull();
  });

  it('인증된 grant의 subject는 소비·만료 뒤에도 돌려주고 미인증·다른 목적·다른 hash는 null이다', async () => {
    const grant = createVerificationGrant('code-2');
    const record = {
      subjectKey: 'v1:subject',
      purpose: 'SIGNUP',
      grantTokenHash: hashVerificationGrant(grant),
      verifiedAt: new Date('2026-04-23T00:00:00.000Z'),
    };

    prisma.verificationCode.findUnique.mockResolvedValue(record);
    await expect(repository.findVerifiedSubject(grant, 'SIGNUP')).resolves.toBe('v1:subject');
    await expect(repository.findVerifiedSubject(grant, 'RESET_PASSWORD')).resolves.toBeNull();
    await expect(
      repository.findVerifiedSubject(createVerificationGrant('code-2'), 'SIGNUP'),
    ).resolves.toBeNull();
    await expect(repository.findVerifiedSubject('not-a-grant', 'SIGNUP')).resolves.toBeNull();

    prisma.verificationCode.findUnique.mockResolvedValue({ ...record, verifiedAt: null });
    await expect(repository.findVerifiedSubject(grant, 'SIGNUP')).resolves.toBeNull();
  });
});
