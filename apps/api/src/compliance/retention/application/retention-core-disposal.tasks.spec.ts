import { describe, expect, it, vi } from 'vitest';
import { RETENTION_DAY_MS, THREE_YEARS_DAYS } from '../catalogue/retention-periods.js';
import {
  dataDisposalRecordDeadline,
  RETENTION_CORE_DISPOSAL_TASKS,
} from './retention-core-disposal.tasks.js';

type TypedSqlLike = { sql: string; values: readonly unknown[] };

const now = new Date('2026-06-01T03:00:00.000Z');

function makeTx() {
  return {
    $queryRawTyped: vi
      .fn<(query: TypedSqlLike) => Promise<unknown[]>>()
      .mockResolvedValue([{ deletedCount: 0 }]),
    retainedVaultObject: { findFirst: vi.fn().mockResolvedValue(null) },
    retainedIdentity: { findFirst: vi.fn().mockResolvedValue(null) },
    archiveJob: { findFirst: vi.fn().mockResolvedValue(null) },
    retentionAccessLog: { findFirst: vi.fn().mockResolvedValue(null) },
    registrationBlock: { findFirst: vi.fn().mockResolvedValue(null) },
    accountCarryover: { findFirst: vi.fn().mockResolvedValue(null) },
    dataDisposalRecord: { findFirst: vi.fn().mockResolvedValue(null) },
  };
}

function task(name: string) {
  const found = RETENTION_CORE_DISPOSAL_TASKS.find((candidate) => candidate.name === name);
  if (!found) throw new Error(`task ${name} required`);
  return found;
}

describe('RETENTION_CORE_DISPOSAL_TASKS', () => {
  it('보관 객체·anchor를 먼저 지우고 주인 없는 case를 그 뒤에 지운다', () => {
    expect(RETENTION_CORE_DISPOSAL_TASKS.map((t) => t.name)).toEqual([
      'retained-vault-object',
      'retained-identity-anchor',
      'detached-archive-job',
      'retention-case',
      'retention-access-log',
      'registration-block',
      'account-carryover',
      'data-disposal-record',
    ]);
  });

  it.each([
    ['retained-vault-object', '"RetainedVaultObject"'],
    ['retained-identity-anchor', '"RetainedIdentity"'],
    ['detached-archive-job', '"ArchiveJob"'],
    ['retention-access-log', '"RetentionAccessLog"'],
    ['registration-block', '"RegistrationBlock"'],
  ] as const)(
    '%s는 지금 시각·한도·작업 이름으로 한 batch를 지우고 지운 행 수를 돌려준다',
    async (name, table) => {
      const tx = makeTx();
      tx.$queryRawTyped.mockResolvedValueOnce([{ deletedCount: 7 }]);

      await expect(task(name).disposeBatch({ tx: tx as never, now, limit: 500 })).resolves.toBe(7);

      const [[query]] = tx.$queryRawTyped.mock.calls as [[TypedSqlLike]];
      expect(query.sql).toContain(table);
      expect(query.sql).toContain('INSERT INTO "DataDisposalRecord"');
      expect(query.values).toEqual([now, 500, name]);
    },
  );

  it('주인 없는 case는 batch를 먼저 잠그고 잠근 case만 다시 확인해 지운 수를 기록한다', async () => {
    const tx = makeTx();
    tx.$queryRawTyped
      .mockResolvedValueOnce([{ id: 'case-1' }, { id: 'case-2' }])
      .mockResolvedValueOnce([{ deletedCount: 1 }]);

    await expect(
      task('retention-case').disposeBatch({ tx: tx as never, now, limit: 500 }),
    ).resolves.toBe(1);

    const [[lock], [dispose]] = tx.$queryRawTyped.mock.calls as [[TypedSqlLike], [TypedSqlLike]];
    expect(lock.sql).toContain('FOR UPDATE SKIP LOCKED');
    expect(lock.sql).not.toContain('DELETE');
    expect(lock.values).toEqual([500]);
    expect(dispose.sql).toContain('ANY($1::text[])');
    expect(dispose.sql).toContain('INSERT INTO "DataDisposalRecord"');
    expect(dispose.values).toEqual([['case-1', 'case-2'], now, 'retention-case']);
  });

  it('잠근 case가 없으면 파기 문장을 부르지 않고 0으로 본다', async () => {
    const tx = makeTx();
    tx.$queryRawTyped.mockResolvedValueOnce([]);

    await expect(
      task('retention-case').disposeBatch({ tx: tx as never, now, limit: 500 }),
    ).resolves.toBe(0);
    expect(tx.$queryRawTyped).toHaveBeenCalledOnce();
  });

  it('파기 기록은 3년 전 기준 시각으로 지우고 지운 수를 같은 문장에서 기록한다', async () => {
    const tx = makeTx();
    tx.$queryRawTyped.mockResolvedValueOnce([{ deletedCount: 3 }]);

    await expect(
      task('data-disposal-record').disposeBatch({ tx: tx as never, now, limit: 500 }),
    ).resolves.toBe(3);

    const [[query]] = tx.$queryRawTyped.mock.calls as [[TypedSqlLike]];
    expect(query.values).toEqual([
      new Date(now.getTime() - THREE_YEARS_DAYS * RETENTION_DAY_MS),
      500,
      'data-disposal-record',
      now,
    ]);
  });

  it('삭제 결과 행이 없거나 count가 null이면 0으로 본다', async () => {
    const tx = makeTx();
    tx.$queryRawTyped.mockResolvedValueOnce([]).mockResolvedValueOnce([{ deletedCount: null }]);

    for (let attempt = 0; attempt < 2; attempt += 1) {
      await expect(
        task('retained-identity-anchor').disposeBatch({ tx: tx as never, now, limit: 500 }),
      ).resolves.toBe(0);
    }
  });

  it('밀린 행이 없으면 기한도 없다', async () => {
    const tx = makeTx();
    tx.$queryRawTyped.mockResolvedValue([]);

    for (const t of RETENTION_CORE_DISPOSAL_TASKS) {
      await expect(t.findOldestDueAt({ tx: tx as never, now })).resolves.toBeNull();
    }
  });

  it('anchor가 지워진 뒤 성공한 archive job은 성공한 순간이 기한이다', async () => {
    const tx = makeTx();
    const lastSucceededAt = new Date('2026-05-31T00:00:00.000Z');
    const updatedAt = new Date('2026-05-31T01:00:00.000Z');
    tx.archiveJob.findFirst
      .mockResolvedValueOnce({ lastSucceededAt, updatedAt })
      .mockResolvedValueOnce({ lastSucceededAt: null, updatedAt });

    await expect(
      task('detached-archive-job').findOldestDueAt({ tx: tx as never, now }),
    ).resolves.toEqual(lastSucceededAt);
    await expect(
      task('detached-archive-job').findOldestDueAt({ tx: tx as never, now }),
    ).resolves.toEqual(updatedAt);
    expect(tx.archiveJob.findFirst).toHaveBeenCalledWith({
      where: { retainedIdentityId: null, status: 'SUCCEEDED' },
      orderBy: [{ lastSucceededAt: 'asc' }, { id: 'asc' }],
      select: { lastSucceededAt: true, updatedAt: true },
    });
  });

  it('anchor는 기한이 지난 가장 이른 disposeAfter를 낸다', async () => {
    const tx = makeTx();
    const disposeAfter = new Date('2026-05-20T00:00:00.000Z');
    tx.retainedIdentity.findFirst.mockResolvedValueOnce({ disposeAfter });

    await expect(
      task('retained-identity-anchor').findOldestDueAt({ tx: tx as never, now }),
    ).resolves.toEqual(disposeAfter);
    expect(tx.retainedIdentity.findFirst).toHaveBeenCalledWith({
      where: { disposeAfter: { lte: now } },
      orderBy: [{ disposeAfter: 'asc' }, { id: 'asc' }],
      select: { disposeAfter: true },
    });
  });

  it('주인 없는 case는 가장 이른 생성 시각을 기한의 상한으로 낸다', async () => {
    const tx = makeTx();
    const createdAt = new Date('2026-04-01T00:00:00.000Z');
    tx.$queryRawTyped.mockResolvedValueOnce([{ createdAt }]);

    await expect(task('retention-case').findOldestDueAt({ tx: tx as never, now })).resolves.toEqual(
      createdAt,
    );
  });

  it('파기 기록은 그 날짜의 3년 기한이 지나기 전에는 기한이 없다', async () => {
    const tx = makeTx();
    const disposalDate = new Date('2023-06-01T00:00:00.000Z');
    const deadline = dataDisposalRecordDeadline(disposalDate);
    tx.dataDisposalRecord.findFirst.mockResolvedValue({ disposalDate });

    await expect(
      task('data-disposal-record').findOldestDueAt({
        tx: tx as never,
        now: new Date(deadline.getTime() - 1),
      }),
    ).resolves.toBeNull();
    await expect(
      task('data-disposal-record').findOldestDueAt({ tx: tx as never, now: deadline }),
    ).resolves.toEqual(deadline);
  });
});

describe('dataDisposalRecordDeadline', () => {
  it('KST 날짜가 끝나는 시각(그날 15:00 UTC)에서 3년 뒤를 기한으로 낸다', () => {
    const disposalDate = new Date('2026-06-01T00:00:00.000Z');
    const kstDayEnd = new Date('2026-06-01T15:00:00.000Z');

    expect(dataDisposalRecordDeadline(disposalDate)).toEqual(
      new Date(kstDayEnd.getTime() + THREE_YEARS_DAYS * RETENTION_DAY_MS),
    );
  });
});
