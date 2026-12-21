import { describe, expect, it, vi } from 'vitest';
import type { ConfigType } from '@nestjs/config';
import type authConfig from '../config/auth.config.js';
import { hashAuthPersistenceDimension } from '../persistence/auth-persistence-dimension.js';
import { AuthAddressRecordEraser } from './auth-address-record-eraser.service.js';

describe('AuthAddressRecordEraser', () => {
  it('deletes the rows kept under the address and returns the HMAC security events carry for it', async () => {
    const settings = { persistenceHmacSecret: 'spec-secret', persistenceHmacKeyVersion: 'v7' };
    const eraser = new AuthAddressRecordEraser(settings as ConfigType<typeof authConfig>);
    const deleteMany = () => ({ deleteMany: vi.fn().mockResolvedValue({ count: 1 }) });
    const tx = {
      loginAttempt: deleteMany(),
      verificationCode: deleteMany(),
      verificationCodeRequestLog: deleteMany(),
    };

    const subjectKey = await eraser.eraseInTransaction(
      tx as unknown as Parameters<AuthAddressRecordEraser['eraseInTransaction']>[0],
      'student@kangwon.ac.kr',
    );

    expect(subjectKey).toBe(
      hashAuthPersistenceDimension('subject', 'student@kangwon.ac.kr', 'spec-secret', 'v7'),
    );
    expect(tx.loginAttempt.deleteMany).toHaveBeenCalledWith({
      where: { emailNormalized: 'student@kangwon.ac.kr' },
    });
    expect(tx.verificationCode.deleteMany).toHaveBeenCalledWith({ where: { subjectKey } });
    expect(tx.verificationCodeRequestLog.deleteMany).toHaveBeenCalledWith({
      where: { subjectKey },
    });
  });

  it('deletes the recovery email with the recovery and find-email records kept under it', async () => {
    const settings = { persistenceHmacSecret: 'spec-secret', persistenceHmacKeyVersion: 'v7' };
    const eraser = new AuthAddressRecordEraser(settings as ConfigType<typeof authConfig>);
    const tx = {
      userRecoveryEmail: {
        findUnique: vi.fn().mockResolvedValue({ emailNormalized: 'backup@example.com' }),
        delete: vi.fn().mockResolvedValue({}),
      },
      verificationCode: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
      verificationCodeRequestLog: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };

    await expect(
      eraser.eraseRecoveryEmailInTransaction(
        tx as unknown as Parameters<AuthAddressRecordEraser['eraseRecoveryEmailInTransaction']>[0],
        'user-1',
      ),
    ).resolves.toBe(true);

    const subjectKey = hashAuthPersistenceDimension(
      'subject',
      'backup@example.com',
      'spec-secret',
      'v7',
    );
    const purpose = { in: ['RECOVERY_EMAIL', 'FIND_EMAIL'] };
    expect(tx.userRecoveryEmail.delete).toHaveBeenCalledWith({ where: { userId: 'user-1' } });
    expect(tx.verificationCode.deleteMany).toHaveBeenCalledWith({
      where: { purpose: 'RECOVERY_EMAIL', eligibleUserId: 'user-1' },
    });
    expect(tx.verificationCode.deleteMany).toHaveBeenCalledWith({ where: { subjectKey, purpose } });
    expect(tx.verificationCodeRequestLog.deleteMany).toHaveBeenCalledWith({
      where: { subjectKey, purpose },
    });
  });

  it('still drops the codes the member asked for when no recovery email is registered', async () => {
    const settings = { persistenceHmacSecret: 'spec-secret', persistenceHmacKeyVersion: 'v7' };
    const eraser = new AuthAddressRecordEraser(settings as ConfigType<typeof authConfig>);
    const tx = {
      userRecoveryEmail: { findUnique: vi.fn().mockResolvedValue(null), delete: vi.fn() },
      verificationCode: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      verificationCodeRequestLog: { deleteMany: vi.fn() },
    };

    await expect(
      eraser.eraseRecoveryEmailInTransaction(
        tx as unknown as Parameters<AuthAddressRecordEraser['eraseRecoveryEmailInTransaction']>[0],
        'user-1',
      ),
    ).resolves.toBe(false);

    expect(tx.verificationCode.deleteMany).toHaveBeenCalledWith({
      where: { purpose: 'RECOVERY_EMAIL', eligibleUserId: 'user-1' },
    });
    expect(tx.userRecoveryEmail.delete).not.toHaveBeenCalled();
    expect(tx.verificationCodeRequestLog.deleteMany).not.toHaveBeenCalled();
  });
});
