import { Module, type Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';
import { RequiredPortsCheckModule } from '#platform/composition/required-ports-check.module.js';
import { AccountIdentifierSourceRegistry } from '#compliance/retention/retained-identities/account-identifier-source.port.js';
import { AccountIdentifierSourceRegistration } from './account-identifier-source.registration.js';

function start(registrations: Type[]) {
  @Module({ providers: [AccountIdentifierSourceRegistry, ...registrations] })
  class SnapshotSourceModule {}

  return Test.createTestingModule({
    imports: [SnapshotSourceModule, RequiredPortsCheckModule],
  }).compile();
}

describe('AccountIdentifierSourceRegistration', () => {
  it('등록한 원천은 받은 transaction client로 계정 식별자를 읽는다', async () => {
    const app = await start([AccountIdentifierSourceRegistration]);
    await app.init();
    const identifiers = {
      id: 'user-1',
      email: 'login-email',
      emailNormalized: 'normalized-login-email',
      deletedAt: null,
    };
    const tx = { userAccount: { findUnique: vi.fn().mockResolvedValue(identifiers) } };

    await expect(
      app.get(AccountIdentifierSourceRegistry).findAccountIdentifiers(tx as never, 'user-1'),
    ).resolves.toEqual(identifiers);
    expect(tx.userAccount.findUnique).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'user-1' },
      select: { id: true, email: true, emailNormalized: true, deletedAt: true },
    });
    await app.close();
  });

  it('등록이 빠지면 port 이름을 적고 시작을 멈춘다', async () => {
    const app = await start([]);

    await expect(app.init()).rejects.toThrow('AccountIdentifierSourceRegistry');
  });
});
