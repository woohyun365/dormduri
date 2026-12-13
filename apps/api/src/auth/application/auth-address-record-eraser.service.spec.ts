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
});
