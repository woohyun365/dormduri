import { describe, expect, it, vi } from 'vitest';
import {
  AUTH_VERIFICATION_MAIL_RETENTION_DAYS,
  RETENTION_DAY_MS,
} from '#compliance/retention/catalogue/retention-periods.js';
import { AuthRetentionDisposalTasks } from './auth-retention-disposal.tasks.js';

type TypedSqlLike = { sql: string; values: readonly unknown[] };

const settings = {
  expiredSessionRetentionDays: 30,
  verificationCodeRetentionDays: 7,
  verificationRequestLogRetentionDays: 90,
  loginAttemptRetentionDays: 14,
  securityEventRetentionDays: 365,
};
const now = new Date('2026-06-01T00:00:00.000Z');

function daysBefore(at: Date, days: number) {
  return new Date(at.getTime() - days * RETENTION_DAY_MS);
}

function makeTx() {
  return {
    $queryRawTyped: vi
      .fn<(query: TypedSqlLike) => Promise<Array<{ deletedCount: number | null }>>>()
      .mockResolvedValue([{ deletedCount: 0 }]),
    authSession: { findFirst: vi.fn().mockResolvedValue(null) },
    verificationCode: { findFirst: vi.fn().mockResolvedValue(null) },
    verificationCodeRequestLog: { findFirst: vi.fn().mockResolvedValue(null) },
    loginAttempt: { findFirst: vi.fn().mockResolvedValue(null) },
    authSecurityEvent: { findFirst: vi.fn().mockResolvedValue(null) },
    authMailOutboxEvent: { findFirst: vi.fn().mockResolvedValue(null) },
    authRealtimeTicket: { findFirst: vi.fn().mockResolvedValue(null) },
  };
}

function task(name: string) {
  const found = new AuthRetentionDisposalTasks(settings).all.find(
    (candidate) => candidate.name === name,
  );
  if (!found) throw new Error(`task ${name} required`);
  return found;
}

describe('AuthRetentionDisposalTasks', () => {
  it('보존 목록의 auth 파기 작업 일곱을 sweep 순서로 둔다', () => {
    expect(new AuthRetentionDisposalTasks(settings).all.map((t) => t.name)).toEqual([
      'auth-expired-session',
      'auth-verification-code',
      'auth-verification-request-log',
      'auth-login-attempt',
      'auth-security-event',
      'auth-verification-mail',
      'auth-realtime-ticket',
    ]);
  });

  it.each([
    ['auth-expired-session', 30, '"AuthSession"'],
    ['auth-verification-code', 7, '"VerificationCode"'],
    ['auth-verification-request-log', 90, '"VerificationCodeRequestLog"'],
    ['auth-login-attempt', 14, '"LoginAttempt"'],
    ['auth-security-event', 365, '"AuthSecurityEvent"'],
    ['auth-verification-mail', AUTH_VERIFICATION_MAIL_RETENTION_DAYS, '"AuthMailOutboxEvent"'],
    ['auth-realtime-ticket', 0, '"AuthRealtimeTicket"'],
  ] as const)(
    '%s는 보존 기간 전 기준 시각과 받은 한도로 한 batch를 지우고 지운 수를 같은 문장에서 기록한다',
    async (name, days, table) => {
      const tx = makeTx();
      tx.$queryRawTyped.mockResolvedValueOnce([{ deletedCount: 42 }]);

      await expect(task(name).disposeBatch({ tx: tx as never, now, limit: 500 })).resolves.toBe(42);

      expect(tx.$queryRawTyped).toHaveBeenCalledOnce();
      const [[query]] = tx.$queryRawTyped.mock.calls as [[TypedSqlLike]];
      expect(query.sql).toContain(table);
      expect(query.sql).toContain('INSERT INTO "DataDisposalRecord"');
      expect(query.values).toEqual([daysBefore(now, days), 500, name, now]);
    },
  );

  it('삭제 결과 행이 없거나 count가 null이면 0으로 본다', async () => {
    const tx = makeTx();
    tx.$queryRawTyped.mockResolvedValueOnce([]).mockResolvedValueOnce([{ deletedCount: null }]);

    await expect(
      task('auth-security-event').disposeBatch({ tx: tx as never, now, limit: 500 }),
    ).resolves.toBe(0);
    await expect(
      task('auth-security-event').disposeBatch({ tx: tx as never, now, limit: 500 }),
    ).resolves.toBe(0);
  });

  it('밀린 행이 없으면 기한도 없다', async () => {
    const tx = makeTx();

    for (const t of new AuthRetentionDisposalTasks(settings).all) {
      await expect(t.findOldestDueAt({ tx: tx as never, now })).resolves.toBeNull();
    }
  });

  it('session은 만료·폐기 시각 가운데 더 이른 기준에 보존 기간을 더해 기한으로 낸다', async () => {
    const tx = makeTx();
    const expiredAt = new Date('2026-04-01T00:00:00.000Z');
    const revokedAt = new Date('2026-03-15T00:00:00.000Z');
    tx.authSession.findFirst
      .mockResolvedValueOnce({ expiresAt: expiredAt })
      .mockResolvedValueOnce({ revokedAt });

    const dueAt = await task('auth-expired-session').findOldestDueAt({ tx: tx as never, now });

    expect(dueAt).toEqual(new Date(revokedAt.getTime() + 30 * RETENTION_DAY_MS));
    expect(tx.authSession.findFirst).toHaveBeenNthCalledWith(1, {
      where: { expiresAt: { lt: daysBefore(now, 30) } },
      orderBy: { expiresAt: 'asc' },
      select: { expiresAt: true },
    });
    expect(tx.authSession.findFirst).toHaveBeenNthCalledWith(2, {
      where: { revokedAt: { lt: daysBefore(now, 30) } },
      orderBy: { revokedAt: 'asc' },
      select: { revokedAt: true },
    });
  });

  it('login attempt는 잠금이 끝난 행만 보고, 실패 시각 없는 행은 지금 기한으로 낸다', async () => {
    const tx = makeTx();
    const cutoff = daysBefore(now, 14);
    tx.loginAttempt.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'row-1' });

    const dueAt = await task('auth-login-attempt').findOldestDueAt({ tx: tx as never, now });

    expect(dueAt).toEqual(now);
    const lockOver = { OR: [{ lockedUntil: null }, { lockedUntil: { lt: cutoff } }] };
    expect(tx.loginAttempt.findFirst).toHaveBeenNthCalledWith(1, {
      where: { lastFailedAt: { lt: cutoff }, ...lockOver },
      orderBy: { lastFailedAt: 'asc' },
      select: { lastFailedAt: true },
    });
    expect(tx.loginAttempt.findFirst).toHaveBeenNthCalledWith(2, {
      where: { lastFailedAt: null, ...lockOver },
      select: { id: true },
    });
  });

  it('security event는 가장 오래된 생성 시각에 보존 기간을 더해 기한으로 낸다', async () => {
    const tx = makeTx();
    const createdAt = new Date('2025-05-01T00:00:00.000Z');
    tx.authSecurityEvent.findFirst.mockResolvedValueOnce({ createdAt });

    await expect(
      task('auth-security-event').findOldestDueAt({ tx: tx as never, now }),
    ).resolves.toEqual(new Date(createdAt.getTime() + 365 * RETENTION_DAY_MS));
  });

  it('실시간 연결 ticket은 지금 전에 만료된 가장 오래된 행의 만료 시각을 기한으로 낸다', async () => {
    const tx = makeTx();
    const expiresAt = new Date('2026-05-31T23:00:00.000Z');
    tx.authRealtimeTicket.findFirst.mockResolvedValueOnce({ expiresAt });

    await expect(
      task('auth-realtime-ticket').findOldestDueAt({ tx: tx as never, now }),
    ).resolves.toEqual(expiresAt);
    expect(tx.authRealtimeTicket.findFirst).toHaveBeenCalledWith({
      where: { expiresAt: { lt: now } },
      orderBy: { expiresAt: 'asc' },
      select: { expiresAt: true },
    });
  });
});
