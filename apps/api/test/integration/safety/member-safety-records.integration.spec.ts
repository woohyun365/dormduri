import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Prisma, PrismaClient } from '@repo/database/client';
import {
  reportDetailResponseSchema,
  reportListResponseSchema,
  safetyRecordSummarySchema,
  safetyRecordYearsSchema,
  type ReportListItem,
} from '@repo/safety-contract';
import request from 'supertest';
import { AuthSessionService } from '#user/auth/sessions/auth-session.service.js';
import { PrismaService } from '#platform/database/prisma.service.js';
import { createIntegrationApp } from '#api-test/integration/_support/integration-app.js';
import {
  createIntegrationAdminPrisma,
  createIntegrationDatabaseSandbox,
  truncateIntegrationSchema,
} from '#api-test/integration/_support/integration-db.js';
import { seedRegisteredAssignedParticipant } from '#api-test/integration/_support/fixtures/participants.fixture.js';
import { seedBaseSeasonFixtures } from '#api-test/integration/_support/fixtures/reference-data.fixture.js';

const SEASON_ID = 'season-integration';
const NEXT_SEASON_ID = 'season-integration-next';
const at = (hour: number) => new Date(Date.UTC(2026, 11, 20, hour));

describe('member safety records integration', () => {
  let prisma: PrismaService;
  // The API role only reads the sanction ledger, so the cases write it on the admin connection.
  let adminPrisma: PrismaClient;
  let authSessionService: AuthSessionService;
  let httpServer: Parameters<typeof request>[0];
  let closeApp: (() => Promise<void>) | null = null;
  let cleanupDb: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    const sandbox = await createIntegrationDatabaseSandbox('ss_records');
    cleanupDb = sandbox.cleanup;
    adminPrisma = createIntegrationAdminPrisma(sandbox);
    const { app, prisma: prismaService } = await createIntegrationApp();
    closeApp = () => app.close();
    prisma = prismaService;
    authSessionService = app.get(AuthSessionService);
    httpServer = app.getHttpServer() as Parameters<typeof request>[0];
  });

  afterAll(async () => {
    await closeApp?.();
    await adminPrisma.$disconnect();
    await cleanupDb?.();
  });

  beforeEach(async () => {
    await truncateIntegrationSchema(prisma);
    await seedBaseSeasonFixtures(prisma);
    for (const name of ['viewer', 'other']) {
      await seedRegisteredAssignedParticipant(prisma, {
        userId: `${name}-user`,
        participantId: `${name}-participant`,
        email: `${name}@kangwon.ac.kr`,
        nickname: name === 'viewer' ? '뷰어' : '다른이',
      });
    }
  });

  async function get(path: string, name = 'viewer') {
    const { accessToken } = await authSessionService.issueAuthResult(
      `${name}-user`,
      `${name}@kangwon.ac.kr`,
      false,
    );
    return request(httpServer).get(path).set('Authorization', `Bearer ${accessToken}`);
  }

  async function seedReport(
    id: string,
    receivedAt: Date,
    data: Partial<Prisma.ReportCaseCreateManyInput> = {},
  ) {
    await prisma.reportCase.create({
      data: {
        id,
        reporterUserId: 'viewer-user',
        targetType: 'PROFILE',
        targetId: `target-of-${id}`,
        reason: 'OTHER',
        riskTier: 'LOW',
        falseReportDisclaimerAcceptedAt: receivedAt,
        targetSnapshot: { targetDisplayName: '지우' },
        receivedAt,
        seasonId: SEASON_ID,
        ...data,
      },
    });
  }

  /** A later season copied from the fixture season, so the summary has two to order. */
  async function seedNextSeason(name: string) {
    const season = await prisma.season.findUniqueOrThrow({ where: { id: SEASON_ID } });
    await prisma.season.create({
      data: {
        ...season,
        id: NEXT_SEASON_ID,
        name,
        academicYear: season.academicYear + 1,
        preparationStartDate: new Date(season.preparationStartDate.getTime() + 180 * 86_400_000),
        matchingStartDate: new Date(season.matchingStartDate.getTime() + 180 * 86_400_000),
      },
    });
  }

  const listIds = async (query: string) => {
    const response = await get(`/api/reports?${query}`);
    expect(response.status).toBe(200);
    const body = reportListResponseSchema.parse(response.body);
    return { ids: body.items.map(({ id }) => id), next: body.pageInfo.nextCursor };
  };

  it('접수부터 처리 완료까지 단계·단계 시각·큰 범위 결과를 본인에게 보인다', async () => {
    await seedReport('report-1', at(1), {
      riskTier: 'HIGH',
      reason: 'THREAT',
      detail: '본인이 쓴 상세',
      optionalBlockResult: { action: 'BLOCK_TARGET', status: 'SUCCEEDED', code: 'BLOCK_CREATED' },
    });
    const detail = async () => {
      const response = await get('/api/reports/report-1');
      expect(response.status).toBe(200);
      return reportDetailResponseSchema.parse(response.body).report;
    };

    const received = await detail();
    expect(received).toMatchObject({
      status: 'RECEIVED',
      targetNickname: '지우',
      targetWithdrawn: false,
      receivedAt: at(1).toISOString(),
      reviewStartedAt: null,
      closedAt: null,
      outcome: null,
      submission: {
        detail: '본인이 쓴 상세',
        optionalActionResult: { status: 'SUCCEEDED', code: 'BLOCK_CREATED' },
        seasonId: SEASON_ID,
      },
      appeal: null,
    });
    expect(received.submission.seasonLabel).not.toBeNull();
    expect(received.submission).not.toHaveProperty('evidenceAttachmentCount');

    await prisma.reportCase.update({
      where: { id: 'report-1' },
      data: { status: 'IN_REVIEW', reviewStartedAt: at(2) },
    });
    expect(await detail()).toMatchObject({
      status: 'IN_REVIEW',
      reviewStartedAt: at(2).toISOString(),
      closedAt: null,
      outcome: null,
    });

    for (const [resolution, outcome] of [
      ['DISMISSED', 'NO_ACTION'],
      ['NO_ACTION', 'NO_ACTION'],
      ['ACTION_TAKEN', 'ACTION_TAKEN'],
    ] as const) {
      await prisma.reportCase.update({
        where: { id: 'report-1' },
        data: { status: 'RESOLVED', closedAt: at(3), resolution },
      });
      const resolved = await detail();
      expect(resolved).toMatchObject({
        status: 'RESOLVED',
        closedAt: at(3).toISOString(),
        outcome,
      });
      expect(JSON.stringify(resolved)).not.toMatch(/DISMISSED|riskTier|HIGH|resolution|target-of/u);
    }
  });

  it('저장한 닉네임이 없으면 시즌 닉네임을, 시즌 기록도 없으면 닉네임을 비우고, 탈퇴한 상대는 저장한 닉네임도 보이지 않는다', async () => {
    const unnamed = {
      targetSnapshot: { targetKind: 'MATCH_REQUEST' },
      targetType: 'MATCH_REQUEST',
    };
    const other = { targetUserId: 'other-user', targetParticipantId: 'other-participant' };
    const reports: [string, Partial<Prisma.ReportCaseCreateManyInput>][] = [
      ['stored', other],
      ['season', { ...unnamed, ...other } as Partial<Prisma.ReportCaseCreateManyInput>],
      [
        'fallback',
        {
          ...unnamed,
          targetUserId: 'other-user',
          targetParticipantId: 'participant-that-is-gone',
        } as Partial<Prisma.ReportCaseCreateManyInput>,
      ],
      ['gone-account', { targetUserId: 'user-that-is-gone' }],
    ];
    for (const [index, [id, data]] of reports.entries()) await seedReport(id, at(9 - index), data);
    const shown = ({ targetNickname, targetWithdrawn }: ReportListItem) =>
      targetWithdrawn ? { targetNickname, withdrawn: true } : targetNickname;
    const names = async () => {
      const list = reportListResponseSchema.parse((await get('/api/reports')).body);
      const details = await Promise.all(
        reports.map(async ([id]) => {
          const response = await get(`/api/reports/${id}`);
          const { report } = reportDetailResponseSchema.parse(response.body);
          return shown(report);
        }),
      );
      expect(list.items.map(shown)).toEqual(details);
      return details;
    };

    const left = { targetNickname: null, withdrawn: true };
    expect(await names()).toEqual(['지우', '다른이', null, left]);

    await prisma.userAccount.update({
      where: { id: 'other-user' },
      data: { deletedAt: await prisma.getDatabaseNow() },
    });
    expect(await names()).toEqual([left, left, left, left]);
  });

  it('신고인은 상대가 받은 조치를, 피신고인은 신고인을 보지 못한다', async () => {
    const endsAt = new Date(Date.UTC(2099, 0, 2));
    await seedReport('report-1', at(1), {
      targetUserId: 'other-user',
      detail: '본인이 쓴 상세',
      status: 'RESOLVED',
      closedAt: at(3),
      resolution: 'ACTION_TAKEN',
    });
    await adminPrisma.sanction.create({
      data: {
        targetUserId: 'other-user',
        kind: 'SUSPENSION',
        severity: 'MAJOR',
        reason: 'OTHER',
        reportCaseId: 'report-1',
        seasonId: SEASON_ID,
        startsAt: at(3),
        endsAt,
        operatorAuditEventId: 'audit-1',
      },
    });

    const report = await get('/api/reports/report-1');
    expect(report.body).toMatchObject({ report: { outcome: 'ACTION_TAKEN' } });
    expect(JSON.stringify([report.body, (await get('/api/reports')).body])).not.toMatch(
      /SUSPENSION|MAJOR|2099/u,
    );

    const notices = await get('/api/enforcements', 'other');
    expect(notices.status).toBe(200);
    const [notice] = (notices.body as { items: { id: string }[] }).items;
    const detail = await get(`/api/enforcements/${notice!.id}`, 'other');
    expect(detail.status).toBe(200);
    expect(JSON.stringify([notices.body, detail.body])).not.toMatch(/viewer|뷰어|본인이 쓴 상세/u);
  });

  it('남의 신고와 없는 신고는 같은 404다', async () => {
    await seedReport('other-report', at(1), { reporterUserId: 'other-user' });

    const others = await get('/api/reports/other-report');
    const missing = await get('/api/reports/missing-report');
    for (const response of [others, missing]) {
      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({ code: 'REPORT_NOT_FOUND' });
    }
    expect((others.body as { message: string }).message).toBe(
      (missing.body as { message: string }).message,
    );
    expect((await get('/api/reports/other-report', 'other')).status).toBe(200);
  });

  it('상세의 이의 문의는 이 신고를 가리키는 본인 문의 가운데 가장 늦은 하나다', async () => {
    await seedReport('report-1', at(1));
    const ticket = (id: string, createdAt: Date, data: object = {}) => ({
      id,
      requesterUserId: 'viewer-user',
      category: 'APPEAL' as const,
      appealCategory: 'REPORT_RESULT' as const,
      subject: '이의',
      relatedEntityId: 'report-1',
      createdAt,
      ...data,
    });
    await prisma.supportTicket.createMany({
      data: [
        ticket('appeal-old', at(4), { status: 'RESOLVED' }),
        ticket('appeal-latest', at(5), { status: 'WAITING_OPERATOR' }),
        ticket('appeal-of-other-report', at(6), { relatedEntityId: 'report-2' }),
        ticket('appeal-of-other-member', at(7), { requesterUserId: 'other-user' }),
        ticket('plain-ticket', at(8), { category: 'REPORT_OR_BLOCK', appealCategory: null }),
      ],
    });

    const response = await get('/api/reports/report-1');
    expect(reportDetailResponseSchema.parse(response.body).report.appeal).toEqual({
      id: 'appeal-latest',
      status: 'WAITING_OPERATOR',
      submittedAt: at(5).toISOString(),
    });
  });

  it('목록은 진행 상태·시즌·시즌 밖으로 거르고 거른 채로 다음 쪽을 잇는다', async () => {
    await seedNextSeason('다음 시즌');
    await seedReport('open-1', at(1));
    await seedReport('review-1', at(2), { status: 'IN_REVIEW', reviewStartedAt: at(3) });
    await seedReport('resolved-1', at(3), {
      status: 'RESOLVED',
      closedAt: at(4),
      resolution: 'NO_ACTION',
    });
    await seedReport('next-1', at(4), { seasonId: NEXT_SEASON_ID });
    await seedReport('no-season', at(5), { seasonId: null });
    await seedReport('gone-season', at(6), { seasonId: 'season-that-is-gone' });
    await seedReport('other-no-season', at(7), { reporterUserId: 'other-user', seasonId: null });

    expect((await listIds('progress=OPEN')).ids).toEqual([
      'gone-season',
      'no-season',
      'next-1',
      'review-1',
      'open-1',
    ]);
    expect((await listIds('progress=RESOLVED')).ids).toEqual(['resolved-1']);
    expect((await listIds(`seasonId=${SEASON_ID}`)).ids).toEqual([
      'resolved-1',
      'review-1',
      'open-1',
    ]);
    expect((await listIds(`seasonId=${SEASON_ID}&progress=OPEN`)).ids).toEqual([
      'review-1',
      'open-1',
    ]);

    const first = await listIds('seasonScope=OUTSIDE_SEASON&limit=1');
    expect(first.ids).toEqual(['gone-season']);
    const second = await listIds(
      `seasonScope=OUTSIDE_SEASON&limit=1&cursor=${encodeURIComponent(first.next ?? '')}`,
    );
    expect(second).toEqual({ ids: ['no-season'], next: null });
  });

  it('기록 요약은 최신 시즌부터 끝난 본인 신고·조치 수를 주고 시즌 밖 수는 시즌 밖 목록의 끝난 행 수와 같다', async () => {
    await seedNextSeason('  ');
    const ended = {
      status: 'RESOLVED' as const,
      closedAt: at(9),
      resolution: 'NO_ACTION' as const,
    };
    await seedReport('season-1', at(1), ended);
    await seedReport('season-2', at(2), ended);
    await seedReport('season-open', at(3));
    await seedReport('next-1', at(3), { ...ended, seasonId: NEXT_SEASON_ID });
    await seedReport('no-season', at(4), { ...ended, seasonId: null });
    await seedReport('no-season-open', at(4), { seasonId: null });
    await seedReport('gone-season', at(5), { ...ended, seasonId: 'season-that-is-gone' });
    await seedReport('other-1', at(6), { ...ended, reporterUserId: 'other-user' });
    await adminPrisma.sanction.createMany({
      data: ['viewer-user', 'other-user'].map((targetUserId) => ({
        targetUserId,
        kind: 'WARNING' as const,
        severity: 'MINOR' as const,
        reason: 'OTHER' as const,
        seasonId: SEASON_ID,
        startsAt: at(1),
        operatorAuditEventId: 'audit-1',
      })),
    });

    const response = await get('/api/records/summary');
    expect(response.status).toBe(200);
    const summary = safetyRecordSummarySchema.parse(response.body);
    const next = await prisma.season.findUniqueOrThrow({ where: { id: NEXT_SEASON_ID } });
    expect(summary.seasons).toEqual([
      {
        seasonId: NEXT_SEASON_ID,
        seasonLabel: `${next.academicYear}년 ${next.semester}학기`,
        reportCount: 1,
        enforcementCount: 0,
      },
      {
        seasonId: SEASON_ID,
        seasonLabel: expect.any(String) as string,
        reportCount: 2,
        enforcementCount: 1,
      },
    ]);
    expect(summary.outsideSeason).toEqual({ reportCount: 2, enforcementCount: 0 });
    expect((await listIds('seasonScope=OUTSIDE_SEASON&progress=RESOLVED')).ids).toHaveLength(
      summary.outsideSeason.reportCount,
    );
  });

  it('끝난 기록이 없으면 빈 요약이고, 진행 중인 기록만 있는 시즌은 시즌 밖 목록에 섞이지 않는다', async () => {
    await seedReport('other-1', at(1), { reporterUserId: 'other-user' });
    await seedReport('open-1', at(2));
    expect((await listIds('seasonScope=OUTSIDE_SEASON')).ids).toEqual([]);
    const response = await get('/api/records/summary');
    expect(safetyRecordSummarySchema.parse(response.body)).toEqual({
      seasons: [],
      outsideSeason: { reportCount: 0, enforcementCount: 0 },
    });
  });

  it('목록은 한국 시간으로 그해에 접수한 신고만 주고 진행 상태와 함께 거른 채로 다음 쪽을 잇는다', async () => {
    const newYear = new Date('2026-12-31T15:00:00.000Z');
    const ended = { status: 'RESOLVED', closedAt: newYear, resolution: 'NO_ACTION' } as const;
    await seedReport('last-year-ended', at(1), ended);
    await seedReport('last-year', new Date(newYear.getTime() - 1));
    await seedReport('this-year', newYear);

    expect((await listIds('year=2027')).ids).toEqual(['this-year']);
    expect((await listIds('year=2026&progress=RESOLVED')).ids).toEqual(['last-year-ended']);
    expect((await listIds('year=2025')).ids).toEqual([]);
    const first = await listIds('year=2026&limit=1');
    expect(first.ids).toEqual(['last-year']);
    expect(
      await listIds(`year=2026&limit=1&cursor=${encodeURIComponent(first.next ?? '')}`),
    ).toEqual({ ids: ['last-year-ended'], next: null });
    expect((await get('/api/reports?year=26')).status).toBe(400);
  });

  it('기록이 있는 해는 본인의 신고와 조치를 합쳐 최신부터 한 번씩이다', async () => {
    const years = async () =>
      safetyRecordYearsSchema.parse((await get('/api/records/years')).body).years;
    expect(await years()).toEqual([]);

    await seedReport('last-moment-of-2025', new Date('2025-12-31T14:59:59.999Z'));
    await seedReport('first-of-2027', new Date('2026-12-31T15:00:00.000Z'));
    await seedReport('other-1', new Date('2023-06-01T00:00:00.000Z'), {
      reporterUserId: 'other-user',
    });
    const sanction = (targetUserId: string, startsAt: Date) => ({
      targetUserId,
      kind: 'WARNING' as const,
      severity: 'MINOR' as const,
      reason: 'OTHER' as const,
      startsAt,
      operatorAuditEventId: 'audit-1',
    });
    await adminPrisma.sanction.createMany({
      data: [
        sanction('viewer-user', at(1)),
        sanction('viewer-user', new Date('2025-03-01T00:00:00.000Z')),
        sanction('other-user', new Date('2022-06-01T00:00:00.000Z')),
      ],
    });

    expect(await years()).toEqual([2027, 2026, 2025]);
  });

  it('DB는 단계와 시각·결과가 맞지 않는 신고를 거부한다', async () => {
    await seedReport('report-1', at(1));
    for (const data of [
      { status: 'RESOLVED' as const },
      { status: 'RESOLVED' as const, closedAt: at(2) },
      { status: 'RESOLVED' as const, resolution: 'NO_ACTION' as const },
      { status: 'IN_REVIEW' as const },
      { reviewStartedAt: at(2) },
      { closedAt: at(2) },
      { resolution: 'DISMISSED' as const },
    ]) {
      await expect(
        prisma.reportCase.update({ where: { id: 'report-1' }, data }),
        JSON.stringify(data),
      ).rejects.toThrow(/ReportCase_review_state_check/u);
    }
  });
});
