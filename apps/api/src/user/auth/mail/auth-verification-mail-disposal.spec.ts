import { AuthMailKind } from '@repo/database/enums';
import { describe, expect, it, vi } from 'vitest';
import {
  AUTH_ACCOUNT_NOTICE_MAIL_KINDS,
  AUTH_VERIFICATION_MAIL_KINDS,
  findOldestAuthVerificationMailBases,
  pruneAuthVerificationMailsBefore,
} from './auth-verification-mail-disposal.js';

type TypedSqlLike = { sql: string; values: readonly unknown[] };

const cutoff = new Date('2026-03-03T00:00:00.000Z');
const now = new Date('2026-06-01T00:00:00.000Z');

function makeTx() {
  return {
    $queryRawTyped: vi
      .fn<(query: TypedSqlLike) => Promise<Array<{ deletedCount: number | null }>>>()
      .mockResolvedValue([{ deletedCount: 0 }]),
    authMailOutboxEvent: { findFirst: vi.fn().mockResolvedValue(null) },
  };
}

function quotedKindsIn(sql: string) {
  const list = /"mailKind" IN \(([^)]*)\)/.exec(sql)?.[1];
  if (list === undefined) throw new Error('mail kind list required');
  return [...list.matchAll(/'([A-Z_]+)'/g)].map((match) => match[1]);
}

describe('auth 메일 종류 나눔', () => {
  it('인증 code 메일과 계정 안내 메일이 모든 메일 종류를 겹침 없이 나눈다', () => {
    const verification = new Set<string>(AUTH_VERIFICATION_MAIL_KINDS);
    const notice = new Set<string>(AUTH_ACCOUNT_NOTICE_MAIL_KINDS);

    expect([...verification].filter((kind) => notice.has(kind))).toEqual([]);
    expect([...verification, ...notice].sort()).toEqual(Object.values(AuthMailKind).sort());
  });

  it('파기 문장은 인증 code 메일 종류만 지운다', async () => {
    const tx = makeTx();

    await pruneAuthVerificationMailsBefore(tx as never, {
      cutoff,
      limit: 500,
      task: 'auth-verification-mail',
      now,
    });

    const [[query]] = tx.$queryRawTyped.mock.calls as [[TypedSqlLike]];
    expect(quotedKindsIn(query.sql).sort()).toEqual([...AUTH_VERIFICATION_MAIL_KINDS].sort());
    expect(query.sql).toContain('INSERT INTO "DataDisposalRecord"');
    expect(query.values).toEqual([cutoff, 500, 'auth-verification-mail', now]);
  });
});

describe('findOldestAuthVerificationMailBases', () => {
  it('발송이 끝난 가장 이른 시각과 끝나지 않은 메일의 가장 이른 만료 시각을 기준 시각 전에서 읽는다', async () => {
    const tx = makeTx();
    const completedAt = new Date('2026-02-01T00:00:00.000Z');
    const expiresAt = new Date('2026-01-15T00:00:00.000Z');
    tx.authMailOutboxEvent.findFirst
      .mockResolvedValueOnce({ completedAt })
      .mockResolvedValueOnce({ expiresAt });

    await expect(findOldestAuthVerificationMailBases(tx as never, cutoff)).resolves.toEqual([
      completedAt,
      expiresAt,
    ]);

    const kinds = { mailKind: { in: [...AUTH_VERIFICATION_MAIL_KINDS] } };
    expect(tx.authMailOutboxEvent.findFirst).toHaveBeenNthCalledWith(1, {
      where: { ...kinds, completedAt: { lt: cutoff } },
      orderBy: { completedAt: 'asc' },
      select: { completedAt: true },
    });
    expect(tx.authMailOutboxEvent.findFirst).toHaveBeenNthCalledWith(2, {
      where: { ...kinds, completedAt: null, expiresAt: { lt: cutoff } },
      orderBy: { expiresAt: 'asc' },
      select: { expiresAt: true },
    });
  });
});
