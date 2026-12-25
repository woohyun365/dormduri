import type { Prisma } from '@repo/database/client';
import type { ReportStatus } from '@repo/database/enums';
import { describe, expect, it } from 'vitest';
import { RetentionWorkerPrismaService } from '../../../src/platform/database/prisma.service.js';
import {
  runRetentionDisposalTask,
  type RetentionWorkerTransactions,
} from '../../../src/retention/application/retention-disposal-runner.js';
import { SAFETY_RECORD_DISPOSAL_TASKS } from '../../../src/social-safety/retention/safety-record-disposal.tasks.js';
import { useAccountLifecycleIntegrationFixture } from '../_support/account-lifecycle.fixture.js';

// Reports, sanctions and content measures go three years after they were made, but not before an open report is closed or
// a sanction ends (docs/policies/data-retention.md #6, DR-R5).
const DAY_MS = 24 * 60 * 60 * 1_000;
const THREE_YEARS_MS = 365 * 3 * DAY_MS;
const NOW = new Date('2027-01-05T03:00:00.000Z');
const CUTOFF = new Date(NOW.getTime() - THREE_YEARS_MS);

const after = (base: Date, ms: number) => new Date(base.getTime() + ms);
const ALMOST = after(CUTOFF, 1);

describe('safety record disposal integration', () => {
  const fixture = useAccountLifecycleIntegrationFixture('safety_record_disposal');

  const worker = (): RetentionWorkerTransactions => fixture.app.get(RetentionWorkerPrismaService);

  function task(name: string) {
    const found = SAFETY_RECORD_DISPOSAL_TASKS.find((candidate) => candidate.name === name);
    if (!found) throw new Error(`${name} disposal task required`);
    return found;
  }

  const dispose = (name: string) =>
    runRetentionDisposalTask(worker(), task(name), {
      now: NOW,
      runDeadlineMs: Date.now() + 60_000,
    });
  const oldestDueAt = (name: string) =>
    worker().$transaction((tx) => task(name).findOldestDueAt({ tx, now: NOW }));

  async function member(id: string, deletedAt: Date | null = null) {
    await fixture.adminPrisma.userAccount.create({
      data: {
        id,
        email: `${id}@kangwon.ac.kr`,
        emailNormalized: `${id}@kangwon.ac.kr`,
        createdAt: after(CUTOFF, -400 * DAY_MS),
        deletedAt,
      },
    });
  }

  describe('신고', () => {
    async function reportCase(
      id: string,
      input: { createdAt?: Date; status?: ReportStatus; closedAt?: Date } = {},
    ) {
      const { createdAt = CUTOFF, status = 'RESOLVED' } = input;
      const closed = status === 'RESOLVED';
      await fixture.adminPrisma.reportCase.create({
        data: {
          id,
          reporterUserId: 'reporter',
          targetType: 'MATCH_REQUEST',
          targetId: `target-${id}`,
          targetUserId: 'reported',
          reason: 'THREAT',
          riskTier: 'HIGH',
          status,
          falseReportDisclaimerAcceptedAt: createdAt,
          targetSnapshot: {},
          receivedAt: createdAt,
          reviewStartedAt: status === 'IN_REVIEW' ? createdAt : null,
          closedAt: closed ? (input.closedAt ?? createdAt) : null,
          resolution: closed ? 'NO_ACTION' : null,
          createdAt,
          events: { create: { eventType: 'REPORT_SUBMITTED', occurredAt: createdAt } },
        },
      });
      await fixture.adminPrisma.retentionCase.create({
        data: {
          id: `case-${id}`,
          reason: 'REPORT_REVIEW',
          sourceTable: 'ReportCase',
          sourceId: id,
          policyVersion: 'test',
          createdAt,
        },
      });
    }

    async function ids() {
      const reports = await fixture.adminPrisma.reportCase.findMany({
        orderBy: { id: 'asc' },
        select: { id: true, _count: { select: { events: true } } },
      });
      const cases = await fixture.adminPrisma.retentionCase.findMany({
        orderBy: { id: 'asc' },
        select: { id: true },
      });
      return {
        reports: reports.map((row) => row.id),
        events: reports.map((row) => row._count.events),
        cases: cases.map((row) => row.id),
      };
    }

    it('끝난 신고만 만든 지 3년에 사건·보존 case와 함께 지우고 열린 신고는 남긴다', async () => {
      await reportCase('closed-3y');
      await reportCase('closed-almost', { createdAt: ALMOST });
      await reportCase('submitted-old', { createdAt: after(CUTOFF, -DAY_MS), status: 'SUBMITTED' });
      await reportCase('in-review-old', { createdAt: after(CUTOFF, -DAY_MS), status: 'IN_REVIEW' });

      await expect(dispose('report-case')).resolves.toMatchObject({
        disposedCount: 1,
        oldestDueAt: null,
      });

      const left = ['closed-almost', 'in-review-old', 'submitted-old'];
      await expect(ids()).resolves.toEqual({
        reports: left,
        events: [1, 1, 1],
        cases: left.map((id) => `case-${id}`),
      });
      await expect(fixture.adminPrisma.reportCaseEvent.count()).resolves.toBe(3);
      await expect(
        fixture.adminPrisma.dataDisposalRecord.findMany({
          select: { task: true, deletedCount: true, oldestBasisAt: true },
        }),
      ).resolves.toEqual([{ task: 'report-case', deletedCount: 1, oldestBasisAt: CUTOFF }]);
    });

    it('만든 지 3년이 지난 열린 신고를 센다', async () => {
      await reportCase('submitted-old', { status: 'SUBMITTED' });
      await reportCase('in-review-old', { status: 'IN_REVIEW' });
      await reportCase('submitted-almost', { createdAt: ALMOST, status: 'SUBMITTED' });
      await reportCase('closed-old');

      await expect(
        worker().$transaction((tx) => task('report-case').countClockNotStarted!({ tx, now: NOW })),
      ).resolves.toBe(2);
    });

    it('3년이 지난 뒤에 끝난 신고의 기한은 끝난 때다', async () => {
      const closedAt = after(NOW, -60_000);
      await reportCase('late', { createdAt: after(CUTOFF, -100 * DAY_MS), closedAt });
      await expect(oldestDueAt('report-case')).resolves.toEqual(closedAt);

      await reportCase('usual', { createdAt: after(CUTOFF, -DAY_MS) });
      await expect(oldestDueAt('report-case')).resolves.toEqual(after(NOW, -DAY_MS));
    });

    it('신고의 보존 case가 아직 보존 신원을 붙잡고 있으면 남긴다', async () => {
      await reportCase('holding');
      const place = (holdUntil: Date) =>
        fixture.adminPrisma.retainedIdentity.create({
          data: {
            originalUserId: 'reported',
            anonymizedActorKey: 'actor',
            displayLabel: '탈퇴한 회원',
            deletedAt: CUTOFF,
            holds: {
              create: { retentionCaseId: 'case-holding', holdReason: 'REPORT_REVIEW', holdUntil },
            },
          },
        });

      await place(after(NOW, 1));
      await expect(dispose('report-case')).resolves.toMatchObject({
        disposedCount: 0,
        oldestDueAt: null,
      });
      await fixture.adminPrisma.retainedIdentity.deleteMany();

      // A hold that ended keeps its case for the orphan case disposal, not the report.
      await place(NOW);
      await expect(dispose('report-case')).resolves.toMatchObject({ disposedCount: 1 });
      await expect(ids()).resolves.toMatchObject({ reports: [], cases: ['case-holding'] });
    });
  });

  describe('제재', () => {
    async function sanction(id: string, data: Partial<Prisma.SanctionUncheckedCreateInput> = {}) {
      const createdAt = (data.createdAt as Date | undefined) ?? CUTOFF;
      await fixture.adminPrisma.sanction.create({
        data: {
          id,
          targetUserId: 'active',
          kind: 'WARNING',
          severity: 'CRITICAL',
          reason: 'THREAT',
          startsAt: createdAt,
          operatorAuditEventId: 'audit',
          ...data,
          createdAt,
        },
      });
    }

    async function left() {
      const rows = await fixture.adminPrisma.sanction.findMany({
        orderBy: { id: 'asc' },
        select: { id: true },
      });
      return rows.map((row) => row.id);
    }

    it('끝난 제재만 만든 지 3년에 지우고, 탈퇴하지 않은 회원의 진행 중 제재는 남긴다', async () => {
      await member('active');
      await sanction('feedback', { kind: 'FEEDBACK' });
      await sanction('warning');
      await sanction('warning-almost', { createdAt: ALMOST });
      await sanction('suspension-ended', { kind: 'SUSPENSION', endsAt: NOW });
      await sanction('suspension-running', { kind: 'SUSPENSION', endsAt: after(NOW, 1) });
      await sanction('suspension-endless', { kind: 'SUSPENSION' });
      await sanction('ban', { kind: 'PERMANENT_BAN' });
      await sanction('ban-revoked', {
        kind: 'PERMANENT_BAN',
        revokedAt: after(NOW, -DAY_MS),
        revokeReason: '재심에서 철회',
      });

      await expect(dispose('sanction')).resolves.toMatchObject({
        disposedCount: 4,
        oldestDueAt: null,
      });

      await expect(left()).resolves.toEqual([
        'ban',
        'suspension-endless',
        'suspension-running',
        'warning-almost',
      ]);
    });

    it('탈퇴한 회원의 끝없는 제재는 탈퇴 3년까지 남기고 그 뒤에 지운다', async () => {
      await member('withdrawn-3y', CUTOFF);
      await member('withdrawn-almost', ALMOST);
      const createdAt = after(CUTOFF, -300 * DAY_MS);
      for (const kind of ['SUSPENSION', 'PERMANENT_BAN'] as const) {
        await sanction(`${kind}-3y`, { kind, targetUserId: 'withdrawn-3y', createdAt });
        await sanction(`${kind}-almost`, { kind, targetUserId: 'withdrawn-almost', createdAt });
      }
      // The deadline is the end of the three years after the withdrawal, not after the sanction.
      await expect(oldestDueAt('sanction')).resolves.toEqual(NOW);

      await expect(dispose('sanction')).resolves.toMatchObject({ disposedCount: 2 });

      await expect(left()).resolves.toEqual(['PERMANENT_BAN-almost', 'SUSPENSION-almost']);
    });

    it('풀리지 않은 재가입 제한이 가리키는 제재는 제한이 끝날 때까지 남긴다', async () => {
      await member('withdrawn', after(CUTOFF, -DAY_MS));
      await sanction('blocking', { kind: 'PERMANENT_BAN', targetUserId: 'withdrawn' });
      await fixture.adminPrisma.registrationBlock.create({
        data: {
          emailHash: 'hash',
          hmacKeyVersion: 'v1',
          withdrawnUserId: 'withdrawn',
          reason: 'PERMANENT_BAN',
          sanctionId: 'blocking',
          blockedUntil: after(NOW, 1),
        },
      });

      await expect(dispose('sanction')).resolves.toMatchObject({
        disposedCount: 0,
        oldestDueAt: null,
      });
      await fixture.adminPrisma.registrationBlock.updateMany({ data: { blockedUntil: NOW } });
      await expect(dispose('sanction')).resolves.toMatchObject({ disposedCount: 1 });
    });

    it('지우는 제재의 참여 숨김도 함께 지운다', async () => {
      await fixture.seedVerifiedUser({
        userId: 'active',
        email: 'active@kangwon.ac.kr',
        nickname: '회원',
        withParticipant: true,
      });
      await sanction('restriction', {
        kind: 'CONTENT_RESTRICTION',
        endsAt: after(CUTOFF, DAY_MS),
        seasonId: 'season-integration',
        participantId: 'active-participant',
        visibilityHolds: {
          create: { participantId: 'active-participant', kind: 'HIDE', placedAt: CUTOFF },
        },
      });

      await expect(dispose('sanction')).resolves.toMatchObject({ disposedCount: 1 });
      await expect(fixture.adminPrisma.participantVisibilityHold.count()).resolves.toBe(0);
    });
  });

  it('임시조치는 만든 지 3년에 지운다', async () => {
    const measure = (id: string, createdAt: Date) => ({
      id,
      targetUserId: 'active',
      targetType: 'MATCH_REQUEST_NOTE' as const,
      targetId: id,
      status: 'DELETED' as const,
      reason: 'THREAT' as const,
      hiddenAt: createdAt,
      deletionDueAt: after(createdAt, 30 * DAY_MS),
      closedAt: after(createdAt, 30 * DAY_MS),
      operatorAuditEventId: 'audit',
      createdAt,
    });
    await fixture.adminPrisma.contentMeasure.createMany({
      data: [measure('3y', CUTOFF), measure('almost', ALMOST)],
    });
    await expect(oldestDueAt('content-measure')).resolves.toEqual(NOW);

    await expect(dispose('content-measure')).resolves.toMatchObject({
      disposedCount: 1,
      oldestDueAt: null,
    });

    await expect(
      fixture.adminPrisma.contentMeasure.findMany({ select: { id: true } }),
    ).resolves.toEqual([{ id: 'almost' }]);
  });
});
