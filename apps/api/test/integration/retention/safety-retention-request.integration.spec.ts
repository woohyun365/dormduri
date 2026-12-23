import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import {
  PrismaService,
  RetentionWorkerPrismaService,
} from '../../../src/platform/database/prisma.service.js';
import {
  RETENTION_SWEEP_PORT,
  type RetentionSweepPort,
} from '../../../src/retention/application/ports/retention-sweep.port.js';
import { safetyRetentionRequestTask } from '../../../src/social-safety/retention/safety-retention-request.task.js';
import { useAccountLifecycleIntegrationFixture } from '../_support/account-lifecycle.fixture.js';

// A report about a member who has already withdrawn leaves a request, and the retention sweep holds that member's
// retained rows for it (data-retention.md DR-R7). The overlap cases stop one transaction right before its commit, so
// the order is fixed instead of left to timing.
const DAY_MS = 24 * 60 * 60 * 1_000;
const THREE_YEARS_MS = 365 * 3 * DAY_MS;

const REPORTER = { userId: 'reporter', email: 'reporter@kangwon.ac.kr', nickname: '신고자' };

type SerializableClient = Pick<PrismaService, 'runSerializableTransaction'>;

/** Stops the next transaction of this client after its work and before its commit; a retry goes on without a stop. */
function stopNextCommit(client: SerializableClient) {
  let markReached!: () => void;
  let release!: () => void;
  const reached = new Promise<void>((resolve) => {
    markReached = resolve;
  });
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const run = client.runSerializableTransaction.bind(client);
  let stopped = false;
  vi.spyOn(client, 'runSerializableTransaction').mockImplementation((work, ...options) =>
    run(
      async (tx) => {
        const result = await work(tx);
        if (!stopped) {
          stopped = true;
          markReached();
          await released;
        }
        return result;
      },
      ...options,
    ),
  );
  return { reached, release };
}

describe('safety retention request integration', () => {
  const fixture = useAccountLifecycleIntegrationFixture('safety_retention_request');

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function seedReporter() {
    await fixture.seedVerifiedUser({ ...REPORTER, withParticipant: true });
  }

  /** A member the reporter has a match request with; a draft participation does not stop the withdrawal. */
  async function seedCounterpart(userId: string) {
    await fixture.seedVerifiedUser({
      userId,
      email: `${userId}@kangwon.ac.kr`,
      nickname: userId,
    });
    const participantId = `${userId}-participant`;
    await fixture.prisma.seasonParticipant.create({
      data: {
        id: participantId,
        seasonId: 'season-integration',
        userId,
        campusCodeSnapshot: 'CHUNCHEON',
        genderSnapshot: 'M',
      },
    });
    const [pairMin, pairMax] = [participantId, `${REPORTER.userId}-participant`].sort();
    const now = await fixture.prisma.getDatabaseNow();
    await fixture.prisma.matchRequest.create({
      data: {
        id: `${userId}-match-request`,
        seasonId: 'season-integration',
        pairKey: `${pairMin}:${pairMax}`,
        pairMinParticipantId: pairMin!,
        pairMaxParticipantId: pairMax!,
        requesterParticipantId: `${REPORTER.userId}-participant`,
        receiverParticipantId: participantId,
        status: 'EXPIRED',
        terminalReason: 'EXPIRED',
        createdAt: new Date(now.getTime() - 2 * DAY_MS),
        expiresAt: new Date(now.getTime() - DAY_MS),
        terminalAt: new Date(now.getTime() - DAY_MS),
      },
    });
  }

  async function withdraw(userId: string): Promise<Date> {
    const accessToken = await fixture.issueAccessToken(userId, `${userId}@kangwon.ac.kr`);
    const response = await request(fixture.httpServer)
      .post('/api/users/me/delete')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ password: 'Pass1234' })
      .expect(201);
    return new Date((response.body as { deletedAt: string }).deletedAt);
  }

  async function report(userId: string) {
    const accessToken = await fixture.issueAccessToken(REPORTER.userId, REPORTER.email);
    return request(fixture.httpServer)
      .post('/api/reports')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        targetType: 'MATCH_REQUEST',
        targetId: `${userId}-match-request`,
        reason: 'THREAT',
        falseReportDisclaimerAccepted: true,
      })
      .expect(201);
  }

  function waitingRequests() {
    return fixture.adminPrisma.safetyRetentionRequest.findMany({
      orderBy: { targetUserId: 'asc' },
      select: { kind: true, targetUserId: true },
    });
  }

  function anchorOf(userId: string) {
    return fixture.adminPrisma.retainedIdentity.findUniqueOrThrow({
      where: { originalUserId: userId },
      select: {
        id: true,
        disposeAfter: true,
        holds: { select: { holdReason: true, holdUntil: true } },
      },
    });
  }

  function vaultObjectsOf(anchorId: string) {
    return fixture.adminPrisma.retainedVaultObject.findMany({
      where: { subjectRetainedIdentityId: anchorId },
      select: { id: true, disposeAfter: true },
    });
  }

  async function expectHeldForReport(userId: string, deletedAt: Date) {
    const heldUntil = new Date(deletedAt.getTime() + THREE_YEARS_MS);
    const anchor = await anchorOf(userId);
    expect(anchor.disposeAfter).toEqual(heldUntil);
    expect(anchor.holds).toContainEqual({ holdReason: 'REPORT_REVIEW', holdUntil: heldUntil });
    return { anchor, heldUntil };
  }

  async function runSweepAfter(deletedAt: Date, days: number) {
    return fixture.retentionSweepScheduler.runSweep(new Date(deletedAt.getTime() + days * DAY_MS));
  }

  it('탈퇴한 회원을 신고하면 정리 작업 한 번에 보존 hold가 정책 기간까지 걸리고 요청 행이 없어진다', async () => {
    await seedReporter();
    await seedCounterpart('withdrawn-target');
    const deletedAt = await withdraw('withdrawn-target');

    await report('withdrawn-target');
    await expect(waitingRequests()).resolves.toEqual([
      { kind: 'HOLD_PLACE', targetUserId: 'withdrawn-target' },
    ]);

    const sweep = await runSweepAfter(deletedAt, 0.5);
    expect(sweep.failedTasks).toEqual([]);
    expect(sweep.results['safety-retention-request']).toEqual({ handledCount: 1 });
    await expect(waitingRequests()).resolves.toEqual([]);

    const { anchor, heldUntil } = await expectHeldForReport('withdrawn-target', deletedAt);
    const objects = await vaultObjectsOf(anchor.id);
    expect(objects.length).toBeGreaterThan(0);
    expect(objects.map((object) => object.disposeAfter)).toEqual(objects.map(() => heldUntil));

    await runSweepAfter(deletedAt, 6);
    await expect(anchorOf('withdrawn-target')).resolves.toMatchObject({ id: anchor.id });
    await expect(vaultObjectsOf(anchor.id)).resolves.toHaveLength(objects.length);
  });

  it('탈퇴하지 않은 회원의 신고는 요청을 남기지 않는다', async () => {
    await seedReporter();
    await seedCounterpart('active-target');

    await report('active-target');

    await expect(waitingRequests()).resolves.toEqual([]);
  });

  it('hold를 건 뒤에 옮긴 보관 객체도 정책 기간까지 남는다', async () => {
    await seedReporter();
    await seedCounterpart('late-archive');
    const deletedAt = await withdraw('late-archive');
    await fixture.adminPrisma.archiveJob.updateMany({
      data: { nextRunAt: new Date(deletedAt.getTime() + 2 * DAY_MS) },
    });
    await report('late-archive');

    await runSweepAfter(deletedAt, 1);
    const { anchor, heldUntil } = await expectHeldForReport('late-archive', deletedAt);
    await expect(vaultObjectsOf(anchor.id)).resolves.toEqual([]);

    await runSweepAfter(deletedAt, 3);
    const objects = await vaultObjectsOf(anchor.id);
    expect(objects.length).toBeGreaterThan(0);
    expect(objects.map((object) => object.disposeAfter)).toEqual(objects.map(() => heldUntil));
  });

  it('요청 하나가 실패하면 그 행과 보존 자료만 남고 다른 요청은 처리되며, 다음 실행이 이어서 처리한다', async () => {
    await seedReporter();
    await seedCounterpart('failing-target');
    await seedCounterpart('other-target');
    const deletedAt = await withdraw('failing-target');
    const otherDeletedAt = await withdraw('other-target');
    // Both rows are archived first, so the failed request also has vault objects to keep.
    await runSweepAfter(deletedAt, 0.5);
    await report('failing-target');
    await report('other-target');

    const failing = await anchorOf('failing-target');
    const failingObjects = await vaultObjectsOf(failing.id);
    expect(failingObjects.length).toBeGreaterThan(0);
    await fixture.adminPrisma.$executeRawUnsafe(
      `CREATE FUNCTION fail_report_hold() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected hold failure'; END $$`,
    );
    await fixture.adminPrisma.$executeRawUnsafe(
      `CREATE TRIGGER fail_report_hold BEFORE INSERT ON "RetainedIdentityHold" FOR EACH ROW WHEN (NEW."retainedIdentityId" = '${failing.id}') EXECUTE FUNCTION fail_report_hold()`,
    );
    const failingRequest = await fixture.adminPrisma.safetyRetentionRequest.findFirstOrThrow({
      where: { targetUserId: 'failing-target' },
      select: { id: true },
    });
    const loggedError = vi.spyOn(Logger.prototype, 'error');
    try {
      // The withdrawal hold has ended by now, so only the waiting request keeps the rows.
      const sweep = await runSweepAfter(deletedAt, 6);
      expect(sweep.failedTasks).toEqual(['safety-retention-request']);
      expect(loggedError).toHaveBeenCalledWith(
        `Retention request failed: safety-retention-request ${failingRequest.id}`,
        expect.stringContaining('injected hold failure'),
      );
    } finally {
      loggedError.mockRestore();
      await fixture.adminPrisma.$executeRawUnsafe(
        'DROP TRIGGER fail_report_hold ON "RetainedIdentityHold"',
      );
      await fixture.adminPrisma.$executeRawUnsafe('DROP FUNCTION fail_report_hold()');
    }

    await expect(waitingRequests()).resolves.toEqual([
      { kind: 'HOLD_PLACE', targetUserId: 'failing-target' },
    ]);
    await expectHeldForReport('other-target', otherDeletedAt);
    await expect(anchorOf('failing-target')).resolves.toEqual(failing);
    await expect(vaultObjectsOf(failing.id)).resolves.toHaveLength(failingObjects.length);

    const next = await runSweepAfter(deletedAt, 6);
    expect(next.failedTasks).toEqual([]);
    await expect(waitingRequests()).resolves.toEqual([]);
    const { heldUntil } = await expectHeldForReport('failing-target', deletedAt);
    const objects = await vaultObjectsOf(failing.id);
    expect(objects.map((object) => object.disposeAfter)).toEqual(
      failingObjects.map(() => heldUntil),
    );
  });

  it('보존 신원이 이미 파기됐으면 hold 없이 요청 행만 지운다', async () => {
    await seedReporter();
    await seedCounterpart('disposed-target');
    const deletedAt = await withdraw('disposed-target');
    await runSweepAfter(deletedAt, 5);
    await expect(fixture.adminPrisma.retainedIdentity.count()).resolves.toBe(0);
    await report('disposed-target');

    const sweep = await runSweepAfter(deletedAt, 6);

    expect(sweep.failedTasks).toEqual([]);
    expect(sweep.results['safety-retention-request']).toEqual({ handledCount: 1 });
    await expect(waitingRequests()).resolves.toEqual([]);
    await expect(fixture.adminPrisma.retainedIdentityHold.count()).resolves.toBe(0);
    await expect(fixture.adminPrisma.retainedVaultObjectHold.count()).resolves.toBe(0);
  });

  it('이 판이 모르는 종류의 요청은 처리하지 않고 남겨 둔다', async () => {
    await seedReporter();
    await seedCounterpart('unknown-kind');
    const deletedAt = await withdraw('unknown-kind');
    // A later release adds a kind and the API then goes back to this one.
    await fixture.adminPrisma.$executeRawUnsafe(
      `ALTER TYPE "SafetyRetentionRequestKind" ADD VALUE IF NOT EXISTS 'LATER_KIND'`,
    );
    await fixture.adminPrisma.$executeRawUnsafe(
      `INSERT INTO "SafetyRetentionRequest" ("id", "kind", "targetUserId", "reportCaseId", "requestedAt") VALUES ('later-request', 'LATER_KIND', 'unknown-kind', 'later-report', now())`,
    );

    const sweep = await runSweepAfter(deletedAt, 0.5);

    expect(sweep.failedTasks).toEqual([]);
    expect(sweep.results['safety-retention-request']).toEqual({ handledCount: 0 });
    await expect(fixture.adminPrisma.safetyRetentionRequest.count()).resolves.toBe(1);
    const anchor = await anchorOf('unknown-kind');
    expect(anchor.holds.map((hold) => hold.holdReason)).not.toContain('REPORT_REVIEW');
  });

  describe('요청 처리와 보관 객체 옮기기가 겹칠 때', () => {
    async function seedOverlap(userId: string) {
      await seedReporter();
      await seedCounterpart(userId);
      const deletedAt = await withdraw(userId);
      await report(userId);
      // One archive job is due, so the stopped transaction is known.
      await fixture.adminPrisma.archiveJob.updateMany({
        where: { target: { not: 'NICKNAME_AUDIT' } },
        data: { nextRunAt: new Date(deletedAt.getTime() + 30 * DAY_MS) },
      });
      const sweepPort = fixture.app.get<RetentionSweepPort>(RETENTION_SWEEP_PORT, {
        strict: false,
      });
      const now = new Date(deletedAt.getTime() + DAY_MS);
      return {
        deletedAt,
        worker: fixture.app.get(RetentionWorkerPrismaService),
        archive: () => sweepPort.retryDueDeletionArchiveJobs(now),
        handleRequests: () =>
          sweepPort.runRequestTask(safetyRetentionRequestTask, now, Date.now() + 60_000),
      };
    }

    async function expectEveryObjectHeld(userId: string, deletedAt: Date) {
      const { anchor, heldUntil } = await expectHeldForReport(userId, deletedAt);
      await expect(waitingRequests()).resolves.toEqual([]);
      const objects = await vaultObjectsOf(anchor.id);
      expect(objects).toHaveLength(1);
      expect(objects[0]?.disposeAfter).toEqual(heldUntil);
    }

    it('옮기기가 먼저 읽고 요청 처리가 먼저 끝나도 새 보관 객체에 hold가 걸린다', async () => {
      const { deletedAt, worker, archive, handleRequests } = await seedOverlap('archive-first');
      const stop = stopNextCommit(worker);

      const archiving = archive();
      await stop.reached;
      await expect(handleRequests()).resolves.toEqual({ handledCount: 1 });
      stop.release();

      await expect(archiving).resolves.toMatchObject({ succeededCount: 1 });
      await expectEveryObjectHeld('archive-first', deletedAt);
    });

    it('요청 처리가 먼저 읽고 옮기기가 먼저 끝나도 새 보관 객체에 hold가 걸린다', async () => {
      const { deletedAt, worker, archive, handleRequests } = await seedOverlap('request-first');
      const stop = stopNextCommit(worker);

      const handling = handleRequests();
      await stop.reached;
      await expect(archive()).resolves.toMatchObject({ succeededCount: 1 });
      stop.release();

      await expect(handling).resolves.toEqual({ handledCount: 1 });
      await expectEveryObjectHeld('request-first', deletedAt);
    });
  });

  describe('신고 접수와 탈퇴가 겹칠 때', () => {
    it('접수가 먼저 읽고 탈퇴가 먼저 끝나도 신고 때문에 보존 자료가 남는다', async () => {
      await seedReporter();
      await seedCounterpart('report-first');
      // The tokens and guards use the same client, so the stop is set on the report's own transaction.
      const accessToken = await fixture.issueAccessToken(REPORTER.userId, REPORTER.email);
      const stop = stopNextCommit(fixture.app.get(PrismaService));
      const reporting = request(fixture.httpServer)
        .post('/api/reports')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          targetType: 'MATCH_REQUEST',
          targetId: 'report-first-match-request',
          reason: 'THREAT',
          falseReportDisclaimerAccepted: true,
        })
        .then((response) => response.status);
      await stop.reached;
      const deletedAt = await withdraw('report-first');
      stop.release();

      await expect(reporting).resolves.toBe(201);
      await runSweepAfter(deletedAt, 0.5);
      await expect(waitingRequests()).resolves.toEqual([]);
      await expectHeldForReport('report-first', deletedAt);
    });

    it('탈퇴가 먼저 읽고 접수가 먼저 끝나도 신고 때문에 보존 자료가 남는다', async () => {
      await seedReporter();
      await seedCounterpart('withdrawal-first');
      const stop = stopNextCommit(fixture.app.get(RetentionWorkerPrismaService));

      const withdrawing = withdraw('withdrawal-first');
      await stop.reached;
      await report('withdrawal-first');
      stop.release();

      const deletedAt = await withdrawing;
      await runSweepAfter(deletedAt, 0.5);
      await expect(waitingRequests()).resolves.toEqual([]);
      await expectHeldForReport('withdrawal-first', deletedAt);
    });
  });
});
