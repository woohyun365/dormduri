import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@repo/database/client';
import {
  disposeDueRetainedIdentities,
  disposeOrphanRetentionCases,
  lockOrphanRetentionCases,
} from '@repo/database/sql';
import { PrismaService, RetentionWorkerPrismaService } from '#platform/database/prisma.service.js';
import { RETENTION_CORE_DISPOSAL_TASKS } from '#compliance/retention/application/retention-core-disposal.tasks.js';
import { runRetentionDisposalTask } from '#compliance/retention/application/retention-disposal-runner.js';
import type { RetentionTaskName } from '#compliance/retention/catalogue/retention-catalogue.types.js';
import { ensureRetentionCaseTx } from '#compliance/retention/vault/retention-case.repository.js';
import { placeRetentionHoldTx } from '@repo/retention-data-access';
import { createIntegrationApp } from '#api-test/integration/_support/integration-app.js';
import {
  createIntegrationAdminPrisma,
  createIntegrationDatabaseSandbox,
  truncateIntegrationSchema,
  type IntegrationDatabaseSandbox,
} from '#api-test/integration/_support/integration-db.js';
import { cleanupIntegrationTestResources } from '#api-test/integration/_support/integration-suite.js';

// The disposal statements and the hold writers meet on the same rows. Each case holds one side's transaction open at a
// known point, so the order is fixed instead of left to timing: a held row is skipped, a deleted row makes the hold
// writer fail, a deletion and its disposal record go back together, and a case that got a hold stays.
const now = new Date('2026-06-01T00:00:00.000Z');
const past = new Date('2026-05-20T00:00:00.000Z');
const later = new Date('2029-05-20T00:00:00.000Z');
const TRANSACTION_TIMEOUT_MS = 20_000;

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** Waits for the held transaction's signal, and fails instead of hanging when the transaction ends first. */
function heldSignal<T>(signal: Promise<T>, transaction: Promise<unknown>): Promise<T> {
  return Promise.race([
    signal,
    transaction.then(() => {
      throw new Error('the held transaction ended before its signal');
    }),
  ]);
}

describe('retention disposal races integration', () => {
  let sandbox: IntegrationDatabaseSandbox;
  let prisma: PrismaService;
  let retentionPrisma: RetentionWorkerPrismaService;
  let adminPrisma: PrismaClient;
  let closeApp: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    sandbox = await createIntegrationDatabaseSandbox('retention_disposal_races');
    adminPrisma = createIntegrationAdminPrisma(sandbox);
    const { app, prisma: prismaService } = await createIntegrationApp();
    closeApp = async () => {
      await app.close();
      await adminPrisma.$disconnect();
    };
    prisma = prismaService;
    retentionPrisma = app.get(RetentionWorkerPrismaService);
  });

  afterAll(async () => {
    await cleanupIntegrationTestResources({ closeApp, cleanupDatabase: sandbox.cleanup });
  });

  beforeEach(async () => {
    await truncateIntegrationSchema(prisma);
    await adminPrisma.retentionCase.createMany({
      data: [
        { id: 'case-deletion', reason: 'ACCOUNT_DELETION', policyVersion: 'integration' },
        { id: 'case-report', reason: 'REPORT_REVIEW', policyVersion: 'integration' },
      ],
    });
    await adminPrisma.retainedIdentity.create({
      data: {
        id: 'anchor-due',
        anonymizedActorKey: 'actor-due',
        displayLabel: '탈퇴한 사용자',
        deletedAt: new Date('2026-05-15T00:00:00.000Z'),
        disposeAfter: past,
        holds: {
          create: {
            retentionCaseId: 'case-deletion',
            holdReason: 'ACCOUNT_DELETION',
            holdUntil: past,
          },
        },
      },
    });
  });

  function task(name: RetentionTaskName) {
    const found = RETENTION_CORE_DISPOSAL_TASKS.find((candidate) => candidate.name === name);
    if (!found) throw new Error(`disposal task ${name} required`);
    return found;
  }

  function runTask(name: RetentionTaskName) {
    return runRetentionDisposalTask(retentionPrisma, task(name), {
      now,
      runDeadlineMs: Date.now() + 60_000,
    });
  }

  function reportHold() {
    return {
      subject: { kind: 'retained-identity', id: 'anchor-due' },
      retentionCaseId: 'case-report',
      holdReason: 'REPORT_REVIEW',
      holdUntil: later,
    } as const;
  }

  async function backendPid(tx: { $queryRaw: PrismaClient['$queryRaw'] }) {
    const [row] = await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`;
    if (!row) throw new Error('backend pid required');
    return row.pid;
  }

  async function waitUntilBlockedBy(blockerPid: number) {
    for (let attempt = 0; attempt < 400; attempt += 1) {
      const [row] = await adminPrisma.$queryRaw<Array<{ waiting: number }>>`
        SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE ${blockerPid} = ANY(pg_blocking_pids(pid))`;
      if ((row?.waiting ?? 0) > 0) return;
      await new Promise((done) => setTimeout(done, 25));
    }
    throw new Error('no session waited for the held transaction');
  }

  it('삭제 뒤 같은 문장의 파기 기록 갱신이 실패하면 삭제도 되돌아간다', async () => {
    const schema = sandbox.schemaName;
    await adminPrisma.$executeRawUnsafe(
      `CREATE FUNCTION "${schema}".fail_disposal_record() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected disposal record failure'; END $$`,
    );
    await adminPrisma.$executeRawUnsafe(
      `CREATE TRIGGER fail_disposal_record BEFORE INSERT ON "${schema}"."DataDisposalRecord" FOR EACH ROW EXECUTE FUNCTION "${schema}".fail_disposal_record()`,
    );

    try {
      await expect(runTask('retained-identity-anchor')).rejects.toThrow(
        'injected disposal record failure',
      );
      await expect(
        adminPrisma.retainedIdentity.count({ where: { id: 'anchor-due' } }),
      ).resolves.toBe(1);
      await expect(
        adminPrisma.retainedIdentityHold.count({ where: { retainedIdentityId: 'anchor-due' } }),
      ).resolves.toBe(1);
      await expect(adminPrisma.dataDisposalRecord.count()).resolves.toBe(0);
    } finally {
      await adminPrisma.$executeRawUnsafe(
        `DROP TRIGGER fail_disposal_record ON "${schema}"."DataDisposalRecord"`,
      );
      await adminPrisma.$executeRawUnsafe(`DROP FUNCTION "${schema}".fail_disposal_record()`);
    }

    await expect(runTask('retained-identity-anchor')).resolves.toMatchObject({ disposedCount: 1 });
    await expect(adminPrisma.retainedIdentity.count({ where: { id: 'anchor-due' } })).resolves.toBe(
      0,
    );
    await expect(
      adminPrisma.dataDisposalRecord.findMany({ select: { task: true, deletedCount: true } }),
    ).resolves.toEqual([{ task: 'retained-identity-anchor', deletedCount: 1 }]);
  });

  it('hold를 쓰는 transaction이 anchor를 잡고 있으면 파기는 건너뛰고, commit된 늦은 기한이 anchor를 남긴다', async () => {
    const locked = deferred();
    const release = deferred();
    const writer = retentionPrisma.$transaction(
      async (tx) => {
        await placeRetentionHoldTx(tx, reportHold());
        locked.resolve();
        await release.promise;
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
    await heldSignal(locked.promise, writer);

    await expect(runTask('retained-identity-anchor')).resolves.toMatchObject({ disposedCount: 0 });
    release.resolve();
    await writer;

    await expect(
      adminPrisma.retainedIdentity.findUniqueOrThrow({
        where: { id: 'anchor-due' },
        select: { disposeAfter: true },
      }),
    ).resolves.toEqual({ disposeAfter: later });
    await expect(runTask('retained-identity-anchor')).resolves.toMatchObject({ disposedCount: 0 });
    await expect(adminPrisma.retainedIdentity.count({ where: { id: 'anchor-due' } })).resolves.toBe(
      1,
    );
  });

  it('파기가 anchor를 먼저 지우면 hold를 쓰는 transaction은 기다린 뒤 실패하고 되돌아간다', async () => {
    const deleted = deferred<number>();
    const release = deferred();
    const disposal = retentionPrisma.$transaction(
      async (tx) => {
        const pid = await backendPid(tx);
        const [row] = await tx.$queryRawTyped(
          disposeDueRetainedIdentities(now, 500, 'retained-identity-anchor'),
        );
        expect(row?.deletedCount).toBe(1);
        deleted.resolve(pid);
        await release.promise;
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
    const disposalPid = await heldSignal(deleted.promise, disposal);

    const writer = retentionPrisma.$transaction((tx) => placeRetentionHoldTx(tx, reportHold()), {
      timeout: TRANSACTION_TIMEOUT_MS,
    });
    const writerOutcome = writer.then(
      () => 'committed',
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    );
    await waitUntilBlockedBy(disposalPid);
    release.resolve();
    await disposal;

    await expect(writerOutcome).resolves.toContain('[retention-hold] retained identity not found');
    await expect(adminPrisma.retainedIdentity.count({ where: { id: 'anchor-due' } })).resolves.toBe(
      0,
    );
    await expect(
      adminPrisma.retainedIdentityHold.count({ where: { retentionCaseId: 'case-report' } }),
    ).resolves.toBe(0);
    await expect(
      adminPrisma.dataDisposalRecord.findMany({ select: { task: true, deletedCount: true } }),
    ).resolves.toEqual([{ task: 'retained-identity-anchor', deletedCount: 1 }]);
  });

  it('hold를 쓰는 transaction이 case를 잡고 있으면 case 작업은 그 case를 건너뛰고, hold가 생긴 case는 남는다', async () => {
    // case-report has no hold yet, so it is an orphan until the writer commits.
    const locked = deferred();
    const release = deferred();
    const writer = retentionPrisma.$transaction(
      async (tx) => {
        const retentionCase = await ensureRetentionCaseTx(tx, { reason: 'REPORT_REVIEW' });
        expect(retentionCase.id).toBe('case-report');
        locked.resolve();
        await release.promise;
        await placeRetentionHoldTx(tx, reportHold());
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
    await heldSignal(locked.promise, writer);

    await expect(runTask('retention-case')).resolves.toMatchObject({ disposedCount: 0 });
    release.resolve();
    await writer;

    await expect(runTask('retention-case')).resolves.toMatchObject({ disposedCount: 0 });
    await expect(adminPrisma.retentionCase.count({ where: { id: 'case-report' } })).resolves.toBe(
      1,
    );
    await expect(
      adminPrisma.retainedIdentityHold.count({ where: { retentionCaseId: 'case-report' } }),
    ).resolves.toBe(1);
  });

  it('case 작업이 case를 먼저 잡아 지우면 hold를 쓰는 transaction은 기다린 뒤 새 case를 연다', async () => {
    const deleted = deferred<number>();
    const release = deferred();
    const disposal = retentionPrisma.$transaction(
      async (tx) => {
        const pid = await backendPid(tx);
        const lockedCases = await tx.$queryRawTyped(lockOrphanRetentionCases(500));
        expect(lockedCases.map((row) => row.id)).toEqual(['case-report']);
        const [row] = await tx.$queryRawTyped(
          disposeOrphanRetentionCases(['case-report'], now, 'retention-case'),
        );
        expect(row?.deletedCount).toBe(1);
        deleted.resolve(pid);
        await release.promise;
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
    const disposalPid = await heldSignal(deleted.promise, disposal);

    const writer = retentionPrisma.$transaction(
      (tx) => ensureRetentionCaseTx(tx, { reason: 'REPORT_REVIEW' }),
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
    await waitUntilBlockedBy(disposalPid);
    release.resolve();
    await disposal;

    const reopened = await writer;
    expect(reopened.id).not.toBe('case-report');
    await expect(adminPrisma.retentionCase.count({ where: { id: 'case-report' } })).resolves.toBe(
      0,
    );
    await expect(adminPrisma.retentionCase.count({ where: { id: reopened.id } })).resolves.toBe(1);
  });

  it('파기 문장은 잠근 뒤 hold가 commit된 case를 새 snapshot으로 다시 보고 지우지 않는다', async () => {
    // The lock statement can take a case whose first hold commits while that statement runs; the disposal statement
    // then gets that case's id with a hold already in place. case-deletion holds the due anchor's hold.
    const [row] = await retentionPrisma.$transaction((tx) =>
      tx.$queryRawTyped(disposeOrphanRetentionCases(['case-deletion'], now, 'retention-case')),
    );

    expect(row?.deletedCount).toBe(0);
    await expect(adminPrisma.retentionCase.count({ where: { id: 'case-deletion' } })).resolves.toBe(
      1,
    );
    await expect(
      adminPrisma.retainedIdentityHold.count({ where: { retentionCaseId: 'case-deletion' } }),
    ).resolves.toBe(1);
    await expect(adminPrisma.dataDisposalRecord.count()).resolves.toBe(0);
  });
});
