import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { notificationPayloadSchemaByKind } from '@repo/notifications-contract';
import {
  createReportResponseSchema,
  reportDetailResponseSchema,
  reportListResponseSchema,
  reportRateLimitErrorSchema,
} from '@repo/safety-contract';
import request from 'supertest';
import { AuthSessionService } from '#user/auth/sessions/auth-session.service.js';
import { PrismaService } from '#platform/database/prisma.service.js';
import { ReportRepository } from '#safety/reports/repositories/report.repository.js';
import { createIntegrationApp } from '#api-test/integration/_support/integration-app.js';
import {
  createIntegrationDatabaseSandbox,
  truncateIntegrationSchema,
} from '#api-test/integration/_support/integration-db.js';
import { injectSerializableConflicts } from '#api-test/integration/_support/serializable-conflict.js';
import { seedActiveMatchFixture } from '#api-test/integration/_support/fixtures/matches.fixture.js';
import { seedBaseSeasonFixtures } from '#api-test/integration/_support/fixtures/reference-data.fixture.js';
import { seedRegisteredAssignedParticipant } from '#api-test/integration/_support/fixtures/participants.fixture.js';

// What one accepted report writes: no candidate event for any reason or risk tier.
const INTAKE_EVENT_TYPES = [
  'REPORT_RECEIPT_NOTIFICATION_QUEUED',
  'REPORT_SUBMITTED',
  'RETENTION_REFERENCE_RECORDED',
];
const HOUR_MS = 60 * 60 * 1000;

describe('Social-safety report intake integration', () => {
  let prisma: PrismaService;
  let authSessionService: AuthSessionService;
  let reportRepository: ReportRepository;
  let httpServer: Parameters<typeof request>[0];
  let closeApp: (() => Promise<void>) | null = null;
  let cleanupDb: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    const sandbox = await createIntegrationDatabaseSandbox('ss_report');
    cleanupDb = sandbox.cleanup;

    const { app, prisma: prismaService } = await createIntegrationApp();
    closeApp = () => app.close();
    prisma = prismaService;
    authSessionService = app.get(AuthSessionService);
    reportRepository = app.get(ReportRepository, { strict: false });
    httpServer = app.getHttpServer() as Parameters<typeof request>[0];
  });

  afterAll(async () => {
    if (closeApp) {
      await closeApp();
    }
    if (cleanupDb) {
      await cleanupDb();
    }
  });

  beforeEach(async () => {
    await truncateIntegrationSchema(prisma);
    await seedBaseSeasonFixtures(prisma);
    await seedRegisteredAssignedParticipant(prisma, {
      userId: 'viewer-user',
      participantId: 'viewer-participant',
      email: 'viewer@kangwon.ac.kr',
      nickname: '뷰어',
    });
    await seedRegisteredAssignedParticipant(prisma, {
      userId: 'target-user',
      participantId: 'target-participant',
      email: 'target@kangwon.ac.kr',
      nickname: '타겟',
    });
  });

  async function issueAccessToken(userId: string, email: string) {
    const issued = await authSessionService.issueAuthResult(userId, email, false);
    return issued.accessToken;
  }

  async function authHeader(userId = 'viewer-user', email = 'viewer@kangwon.ac.kr') {
    return `Bearer ${await issueAccessToken(userId, email)}`;
  }

  function pairKey() {
    return ['viewer-participant', 'target-participant'].sort().join(':');
  }

  async function expectNoReportSideEffects() {
    await expect(prisma.reportCase.count()).resolves.toBe(0);
    await expect(prisma.reportCaseEvent.count()).resolves.toBe(0);
    await expect(prisma.userNotification.count()).resolves.toBe(0);
    await expect(prisma.notificationOutboxEvent.count()).resolves.toBe(0);
  }

  async function reportEventTypes(reportCaseId: string) {
    const events = await prisma.reportCaseEvent.findMany({
      where: { reportCaseId },
      select: { eventType: true },
    });
    return events.map(({ eventType }) => eventType).sort();
  }

  /** Earlier reports of the viewer about other members, received this many hours ago by the database clock. */
  async function seedEarlierReports(hoursAgo: readonly number[]) {
    const now = await prisma.getDatabaseNow();
    const receivedAts = hoursAgo.map((hours) => new Date(now.getTime() - hours * HOUR_MS));
    await prisma.reportCase.createMany({
      data: receivedAts.map((receivedAt, index) => ({
        id: `earlier-report-${index}`,
        reporterUserId: 'viewer-user',
        targetType: 'PROFILE' as const,
        targetId: `earlier-target-${index}`,
        reason: 'OTHER' as const,
        riskTier: 'LOW' as const,
        falseReportDisclaimerAcceptedAt: receivedAt,
        targetSnapshot: {},
        receivedAt,
      })),
    });
    return receivedAts;
  }

  async function submitProfileReport(extra: Record<string, unknown> = {}) {
    return request(httpServer)
      .post('/api/reports')
      .set('Authorization', await authHeader())
      .send({
        targetType: 'PROFILE',
        targetId: 'target-user',
        reason: 'OTHER',
        falseReportDisclaimerAccepted: true,
        ...extra,
      });
  }

  async function seedPendingMatchRequest() {
    await prisma.matchRequest.create({
      data: {
        id: 'report-match-request',
        seasonId: 'season-integration',
        pairKey: pairKey(),
        pairMinParticipantId: ['viewer-participant', 'target-participant'].sort()[0]!,
        pairMaxParticipantId: ['viewer-participant', 'target-participant'].sort()[1]!,
        requesterParticipantId: 'viewer-participant',
        receiverParticipantId: 'target-participant',
        status: 'PENDING',
        createdAt: new Date('2026-06-08T00:00:00.000Z'),
        expiresAt: new Date('2026-07-08T00:00:00.000Z'),
      },
    });
  }

  async function seedDirectThreadWithMessage() {
    await prisma.conversationThread.create({
      data: {
        id: 'report-thread',
        seasonId: 'season-integration',
        pairKey: pairKey(),
        participantAId: ['viewer-participant', 'target-participant'].sort()[0]!,
        participantBId: ['viewer-participant', 'target-participant'].sort()[1]!,
        openedByParticipantId: 'viewer-participant',
        threadKind: 'DIRECT',
        status: 'READ_ONLY',
        closedReason: 'USER_BLOCKED',
        closedAt: await prisma.getDatabaseNow(),
      },
    });
    await prisma.conversationThreadMember.createMany({
      data: [
        { threadId: 'report-thread', participantId: 'viewer-participant' },
        { threadId: 'report-thread', participantId: 'target-participant' },
      ],
    });
    await prisma.conversationMessage.create({
      data: {
        id: 'report-message',
        threadId: 'report-thread',
        senderParticipantId: 'target-participant',
        body: 'notification이나 report event에 복사되면 안 되는 원문',
        sentAt: await prisma.getDatabaseNow(),
      },
    });
  }

  it('profile report는 intake case/event/receipt notification을 만들고 response status는 RECEIVED만 반환한다', async () => {
    const response = await request(httpServer)
      .post('/api/reports')
      .set('Authorization', await authHeader())
      .send({
        targetType: 'PROFILE',
        targetId: 'target-user',
        reason: 'SEXUAL_HARASSMENT',
        detail: '신고 상세는 notification payload에 들어가면 안 됩니다.',
        falseReportDisclaimerAccepted: true,
      })
      .expect(201);

    const body = createReportResponseSchema.parse(response.body);
    expect(body).toMatchObject({
      received: true,
      report: { targetType: 'PROFILE', reason: 'SEXUAL_HARASSMENT', status: 'RECEIVED' },
      optionalActionResult: null,
    });

    await expect(prisma.reportCase.count()).resolves.toBe(1);
    await expect(reportEventTypes(body.report.id)).resolves.toEqual(INTAKE_EVENT_TYPES);
    const notification = await prisma.userNotification.findFirstOrThrow({
      where: { recipientUserId: 'viewer-user', kind: 'REPORT_RECEIVED' },
    });
    expect(notification).toMatchObject({
      actorType: 'SYSTEM',
      actorUserId: null,
      targetType: 'REPORT',
      targetId: body.report.id,
    });
    // The report id sits in the target; the payload keeps state and time only.
    expect(() =>
      notificationPayloadSchemaByKind.REPORT_RECEIVED.parse(notification.payload),
    ).not.toThrow();
    expect(JSON.stringify(notification.payload)).not.toContain('신고 상세');
  });

  it('same reporter/target/reason concurrent report는 하나의 open case로 수렴한다', async () => {
    const authorization = await authHeader();

    const [first, second] = await Promise.all([
      request(httpServer)
        .post('/api/reports')
        .set('Authorization', authorization)
        .send({
          targetType: 'PROFILE',
          targetId: 'target-user',
          reason: 'OTHER',
          falseReportDisclaimerAccepted: true,
        })
        .expect(201),
      request(httpServer)
        .post('/api/reports')
        .set('Authorization', authorization)
        .send({
          targetType: 'PROFILE',
          targetId: 'target-user',
          reason: 'OTHER',
          falseReportDisclaimerAccepted: true,
        })
        .expect(201),
    ]);

    const bodies = [
      createReportResponseSchema.parse(first.body),
      createReportResponseSchema.parse(second.body),
    ];
    expect(bodies.map((body) => body.received).sort()).toEqual([false, true]);
    expect(new Set(bodies.map((body) => body.report.id)).size).toBe(1);
    await expect(prisma.reportCase.count()).resolves.toBe(1);
    await expect(
      prisma.reportCaseEvent.count({ where: { eventType: 'REPORT_REPLAYED' } }),
    ).resolves.toBe(1);
  });

  it('24시간 안의 열째 신고까지 접수하고 열한째는 429로 막으며 함께 요청한 차단도 하지 않는다', async () => {
    const receivedAts = await seedEarlierReports([1, 2, 3, 4, 5, 6, 7, 8, 20]);

    const tenth = await submitProfileReport();
    expect(tenth.status).toBe(201);

    const eleventh = await submitProfileReport({
      reason: 'THREAT',
      optionalAction: 'BLOCK_TARGET',
    });
    expect(eleventh.status).toBe(429);
    const error = reportRateLimitErrorSchema.parse(eleventh.body);
    const retryAt = receivedAts[8]!.getTime() + 24 * HOUR_MS;
    expect(new Date(error.retryAt).getTime()).toBe(retryAt);
    const retryAfter = Number(eleventh.headers['retry-after']);
    expect(eleventh.body).toMatchObject({ retryAfterSeconds: retryAfter });
    expect(retryAfter).toBeGreaterThan(3.9 * 3_600);
    expect(retryAfter).toBeLessThanOrEqual(4 * 3_600);

    await expect(prisma.reportCase.count()).resolves.toBe(10);
    await expect(prisma.userBlock.count()).resolves.toBe(0);
    await expect(
      prisma.userNotification.count({ where: { kind: 'REPORT_RECEIVED' } }),
    ).resolves.toBe(1);
  });

  it('24시간이 지난 신고와 열린 신고에 합쳐진 재전송은 한도에 세지 않는다', async () => {
    await seedEarlierReports([1, 2, 3, 4, 5, 6, 7, 8, 24]);

    expect((await submitProfileReport()).status).toBe(201);
    for (let resend = 0; resend < 3; resend += 1) {
      const merged = await submitProfileReport();
      expect(merged.status).toBe(201);
      expect(createReportResponseSchema.parse(merged.body).received).toBe(false);
    }
    expect((await submitProfileReport({ reason: 'SPAM_OR_AD' })).status).toBe(201);

    // Ten new reports are inside the window now. A resend still merges, only a new one is refused.
    expect((await submitProfileReport()).status).toBe(201);
    expect((await submitProfileReport({ reason: 'THREAT' })).status).toBe(429);
  });

  it('아홉 건 뒤 동시에 보낸 새 신고 둘은 하나만 접수되어 한도를 넘지 않는다', async () => {
    await seedEarlierReports([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    // Neither transaction goes on until both have counted nine reports, so the two always overlap.
    const count = reportRepository.listRecentReceivedAts.bind(reportRepository);
    let release = () => {};
    const bothCounted = new Promise<void>((resolve) => {
      release = resolve;
    });
    const spy = vi
      .spyOn(reportRepository, 'listRecentReceivedAts')
      .mockImplementation(async (input) => {
        const receivedAts = await count(input);
        if (spy.mock.calls.length >= 2) release();
        await bothCounted;
        return receivedAts;
      });

    const responses = await Promise.all([
      submitProfileReport({ reason: 'OTHER' }),
      submitProfileReport({ reason: 'THREAT' }),
    ]).finally(() => spy.mockRestore());

    expect(responses.map(({ status }) => status).sort()).toEqual([201, 429]);
    await expect(prisma.reportCase.count()).resolves.toBe(10);
  });

  it('검토 중인 신고에는 재전송이 합쳐지고, 처리가 끝난 신고 뒤에는 같은 신고를 새로 접수한다', async () => {
    const first = createReportResponseSchema.parse((await submitProfileReport()).body);
    const now = await prisma.getDatabaseNow();
    await prisma.reportCase.update({
      where: { id: first.report.id },
      data: { status: 'IN_REVIEW', reviewStartedAt: now },
    });

    const merged = createReportResponseSchema.parse((await submitProfileReport()).body);
    expect(merged).toMatchObject({
      received: false,
      report: { id: first.report.id, status: 'RECEIVED' },
    });

    await prisma.reportCase.update({
      where: { id: first.report.id },
      data: { status: 'RESOLVED', closedAt: now, resolution: 'NO_ACTION' },
    });
    const again = createReportResponseSchema.parse((await submitProfileReport()).body);
    expect(again.received).toBe(true);
    expect(again.report.id).not.toBe(first.report.id);
    await expect(prisma.reportCase.count()).resolves.toBe(2);
  });

  it('합쳐질 열린 신고가 접수 도중에 끝나면 DB 오류 대신 새 신고로 접수한다', async () => {
    const first = createReportResponseSchema.parse((await submitProfileReport()).body);
    const findOpenCase = reportRepository.findOpenCase.bind(reportRepository);
    const spy = vi
      .spyOn(reportRepository, 'findOpenCase')
      // The intake does not see the open report yet, so its own row breaks the unique index.
      .mockResolvedValueOnce(null)
      .mockImplementationOnce(async (input) => {
        await prisma.reportCase.update({
          where: { id: first.report.id },
          data: { status: 'RESOLVED', resolution: 'NO_ACTION', closedAt: new Date() },
        });
        return findOpenCase(input);
      });
    try {
      const response = await submitProfileReport();

      expect(response.status).toBe(201);
      const second = createReportResponseSchema.parse(response.body);
      expect(second.report.id).not.toBe(first.report.id);
      await expect(reportEventTypes(second.report.id)).resolves.toEqual(INTAKE_EVENT_TYPES);
      expect(spy).toHaveBeenCalledTimes(3);
    } finally {
      spy.mockRestore();
    }
  });

  it('고위험 신고 접수만으로 피신고인의 상태·고지·알림이 바뀌지 않고 접수 응답과 알림에 위험 등급이 없다', async () => {
    const targetBefore = await prisma.seasonParticipant.findUniqueOrThrow({
      where: { id: 'target-participant' },
    });
    const response = await submitProfileReport({ reason: 'THREAT', detail: '위협 신고 상세' });
    expect(response.status).toBe(201);

    await expect(
      prisma.seasonParticipant.findUniqueOrThrow({ where: { id: 'target-participant' } }),
    ).resolves.toEqual(targetBefore);
    const notices = await request(httpServer)
      .get('/api/enforcements')
      .set('Authorization', await authHeader('target-user', 'target@kangwon.ac.kr'))
      .expect(200);
    expect(notices.body).toMatchObject({ items: [] });

    const notifications = await prisma.userNotification.findMany();
    expect(notifications.map(({ recipientUserId, kind }) => [recipientUserId, kind])).toEqual([
      ['viewer-user', 'REPORT_RECEIVED'],
    ]);
    for (const shown of [response.body, notifications[0]?.payload]) {
      expect(JSON.stringify(shown)).not.toMatch(/riskTier|HIGH|resolution|outcome|위협 신고 상세/u);
    }
  });

  it('report가 충돌로 재시도를 다 쓰면 503과 Retry-After를 주고 아무것도 남기지 않으며, 다시 보내면 접수된다', async () => {
    const authorization = await authHeader();
    const submit = () =>
      request(httpServer).post('/api/reports').set('Authorization', authorization).send({
        targetType: 'PROFILE',
        targetId: 'target-user',
        reason: 'OTHER',
        falseReportDisclaimerAccepted: true,
      });

    const seen = injectSerializableConflicts(prisma, (order) => order < 4);
    const exhausted = await submit().expect(503).expect('Retry-After', '1');

    expect(exhausted.body).toMatchObject({
      success: false,
      code: 'TRANSACTION_RETRY_EXHAUSTED',
      retryAfterSeconds: 1,
    });
    expect(seen()).toBe(4);
    await expectNoReportSideEffects();

    const retried = await submit().expect(201);
    expect(createReportResponseSchema.parse(retried.body).received).toBe(true);
    await expect(prisma.reportCase.count()).resolves.toBe(1);
  });

  it('optional block이 재시도를 다 쓰면 report는 남고 result에 재시도 소진 code를 기록한다', async () => {
    const authorization = await authHeader();

    // 순서 0은 report 접수, 1~4는 block의 네 시도, 5는 block 결과 기록이다.
    const seen = injectSerializableConflicts(prisma, (order) => order >= 1 && order <= 4);
    const response = await request(httpServer)
      .post('/api/reports')
      .set('Authorization', authorization)
      .send({
        targetType: 'PROFILE',
        targetId: 'target-user',
        reason: 'THREAT',
        optionalAction: 'BLOCK_TARGET',
        falseReportDisclaimerAccepted: true,
      })
      .expect(201);

    expect(seen()).toBe(6);
    expect(createReportResponseSchema.parse(response.body)).toMatchObject({
      received: true,
      optionalActionResult: {
        action: 'BLOCK_TARGET',
        status: 'FAILED',
        code: 'TRANSACTION_RETRY_EXHAUSTED',
      },
    });
    await expect(prisma.reportCase.count()).resolves.toBe(1);
    await expect(prisma.userBlock.count()).resolves.toBe(0);
  });

  it('optional block 결과 기록만 재시도를 다 쓰면 503을 주고, 다시 보내면 report와 block이 늘지 않는다', async () => {
    const authorization = await authHeader();
    const submit = () =>
      request(httpServer).post('/api/reports').set('Authorization', authorization).send({
        targetType: 'PROFILE',
        targetId: 'target-user',
        reason: 'THREAT',
        optionalAction: 'BLOCK_TARGET',
        falseReportDisclaimerAccepted: true,
      });

    // 순서 0은 report 접수, 1은 block, 2~5는 block 결과 기록의 네 시도다.
    const seen = injectSerializableConflicts(prisma, (order) => order >= 2 && order <= 5);
    const exhausted = await submit().expect(503).expect('Retry-After', '1');

    expect(exhausted.body).toMatchObject({ code: 'TRANSACTION_RETRY_EXHAUSTED' });
    expect(seen()).toBe(6);

    const retried = await submit().expect(201);
    expect(createReportResponseSchema.parse(retried.body)).toMatchObject({
      received: false,
      optionalActionResult: {
        action: 'BLOCK_TARGET',
        status: 'SUCCEEDED',
        code: 'BLOCK_ALREADY_ACTIVE',
      },
    });
    await expect(prisma.reportCase.count()).resolves.toBe(1);
    await expect(prisma.userBlock.count()).resolves.toBe(1);
  });

  it('optional block active match 실패는 report를 rollback하지 않고 result/event로 기록한다', async () => {
    await seedActiveMatchFixture(prisma, {
      activeMatchId: 'active-match-report',
      participantAId: 'viewer-participant',
      participantBId: 'target-participant',
    });

    const response = await request(httpServer)
      .post('/api/reports')
      .set('Authorization', await authHeader())
      .send({
        targetType: 'PROFILE',
        targetId: 'target-user',
        reason: 'THREAT',
        optionalAction: 'BLOCK_TARGET',
        falseReportDisclaimerAccepted: true,
      })
      .expect(201);

    const body = createReportResponseSchema.parse(response.body);
    expect(body).toMatchObject({
      received: true,
      optionalActionResult: {
        action: 'BLOCK_TARGET',
        status: 'FAILED',
        code: 'ACTIVE_MATCH_BLOCK_NOT_ALLOWED',
      },
    });
    await expect(prisma.reportCase.count()).resolves.toBe(1);
    await expect(prisma.userBlock.count()).resolves.toBe(0);
    await expect(
      prisma.reportCaseEvent.count({ where: { eventType: 'OPTIONAL_BLOCK_RESULT_RECORDED' } }),
    ).resolves.toBe(1);
  });

  it('match request report는 당사자 request pointer만 snapshot하고 lifecycle을 변경하지 않는다', async () => {
    await seedPendingMatchRequest();

    const response = await request(httpServer)
      .post('/api/reports')
      .set('Authorization', await authHeader())
      .send({
        targetType: 'MATCH_REQUEST',
        targetId: 'report-match-request',
        reason: 'HATE_OR_DISCRIMINATION',
        falseReportDisclaimerAccepted: true,
      })
      .expect(201);
    const body = createReportResponseSchema.parse(response.body);

    const reportCase = await prisma.reportCase.findUniqueOrThrow({ where: { id: body.report.id } });
    expect(reportCase.targetType).toBe('MATCH_REQUEST');
    expect(reportCase.targetMatchRequestId).toBe('report-match-request');
    expect(reportCase.targetUserId).toBe('target-user');
    await expect(
      prisma.matchRequest.findUniqueOrThrow({ where: { id: 'report-match-request' } }),
    ).resolves.toMatchObject({ status: 'PENDING', terminalReason: null });
  });

  it('chat thread report는 thread pointer만 snapshot하고 chat state를 변경하지 않는다', async () => {
    await seedDirectThreadWithMessage();

    const response = await request(httpServer)
      .post('/api/reports')
      .set('Authorization', await authHeader())
      .send({
        targetType: 'CHAT_THREAD',
        targetId: 'report-thread',
        reason: 'OTHER',
        falseReportDisclaimerAccepted: true,
      })
      .expect(201);
    const body = createReportResponseSchema.parse(response.body);

    const reportCase = await prisma.reportCase.findUniqueOrThrow({ where: { id: body.report.id } });
    expect(reportCase.targetType).toBe('CHAT_THREAD');
    expect(reportCase.targetThreadId).toBe('report-thread');
    expect(reportCase.targetUserId).toBe('target-user');
    await expect(
      prisma.conversationThread.findUniqueOrThrow({ where: { id: 'report-thread' } }),
    ).resolves.toMatchObject({ status: 'READ_ONLY', closedReason: 'USER_BLOCKED' });
  });

  it('support ticket target은 report API에서 probing-safe unsupported로 닫는다', async () => {
    const response = await request(httpServer)
      .post('/api/reports')
      .set('Authorization', await authHeader())
      .send({
        targetType: 'SUPPORT_TICKET',
        targetId: 'support-ticket-id',
        reason: 'OTHER',
        falseReportDisclaimerAccepted: true,
      })
      .expect(400);

    expect(response.body).toMatchObject({ code: 'REPORT_TARGET_NOT_SUPPORTED' });
    await expectNoReportSideEffects();
  });

  it('self profile target은 transaction 내부 target policy reject 후 report side effect를 남기지 않는다', async () => {
    const response = await request(httpServer)
      .post('/api/reports')
      .set('Authorization', await authHeader())
      .send({
        targetType: 'PROFILE',
        targetId: 'viewer-user',
        reason: 'OTHER',
        falseReportDisclaimerAccepted: true,
      })
      .expect(404);

    expect(response.body).toMatchObject({ code: 'REPORT_TARGET_NOT_REPORTABLE' });
    await expectNoReportSideEffects();
  });

  it('hidden target profile은 report intake에서 projection 변경 없이 probing-safe reject한다', async () => {
    await prisma.seasonParticipant.update({
      where: { id: 'target-participant' },
      data: {
        hiddenByAdminAt: await prisma.getDatabaseNow(),
        hiddenReasonCode: 'SAFETY_REVIEW',
      },
    });

    const response = await request(httpServer)
      .post('/api/reports')
      .set('Authorization', await authHeader())
      .send({
        targetType: 'PROFILE',
        targetId: 'target-user',
        reason: 'OTHER',
        falseReportDisclaimerAccepted: true,
      })
      .expect(404);

    expect(response.body).toMatchObject({ code: 'REPORT_TARGET_NOT_REPORTABLE' });
    await expectNoReportSideEffects();
    await expect(
      prisma.seasonParticipant.findUniqueOrThrow({ where: { id: 'target-participant' } }),
    ).resolves.toMatchObject({ hiddenReasonCode: 'SAFETY_REVIEW' });
  });

  it('FALSE_PROFILE profile report는 접수 사건만 기록하고 접수 알림 말고 다른 알림을 만들지 않는다', async () => {
    const response = await request(httpServer)
      .post('/api/reports')
      .set('Authorization', await authHeader())
      .send({
        targetType: 'PROFILE',
        targetId: 'target-user',
        reason: 'FALSE_PROFILE',
        falseReportDisclaimerAccepted: true,
      })
      .expect(201);
    const body = createReportResponseSchema.parse(response.body);

    await expect(reportEventTypes(body.report.id)).resolves.toEqual(INTAKE_EVENT_TYPES);
    await expect(
      prisma.userNotification.count({ where: { kind: { not: 'REPORT_RECEIVED' } } }),
    ).resolves.toBe(0);
    await expect(
      prisma.seasonParticipant.count({ where: { hiddenByAdminAt: { not: null } } }),
    ).resolves.toBe(0);
  });

  it.each([
    ['PROFILE', 'target-user'],
    ['MATCH_REQUEST', 'report-match-request'],
    ['CHAT_THREAD', 'report-thread'],
    ['CHAT_MESSAGE', 'report-message'],
  ] as const)(
    '%s 신고는 신고 당시 닉네임을 본인 목록과 상세에만 보이고 알림에는 싣지 않는다',
    async (targetType, targetId) => {
      await seedPendingMatchRequest();
      await seedDirectThreadWithMessage();
      const submitted = await submitProfileReport({ targetType, targetId });
      expect(submitted.status).toBe(201);
      const { id } = createReportResponseSchema.parse(submitted.body).report;
      const shownNames = async () => {
        const authorization = await authHeader();
        const read = (path: string) =>
          request(httpServer).get(path).set('Authorization', authorization).expect(200);
        const list = reportListResponseSchema.parse((await read('/api/reports')).body);
        const detail = reportDetailResponseSchema.parse((await read(`/api/reports/${id}`)).body);
        return [...list.items, detail.report].map(({ targetNickname, targetWithdrawn }) => ({
          targetNickname,
          targetWithdrawn,
        }));
      };

      const named = { targetNickname: '타겟', targetWithdrawn: false };
      expect(await shownNames()).toEqual([named, named]);

      // An operator who replaces the nickname rewrites the season's copy too.
      await prisma.seasonParticipantProfile.update({
        where: { participantId: 'target-participant' },
        data: { nicknameSnapshot: '임시이름', nicknameNormalizedSnapshot: '임시이름' },
      });
      expect(await shownNames()).toEqual([named, named]);

      await prisma.userAccount.update({
        where: { id: 'target-user' },
        data: { deletedAt: await prisma.getDatabaseNow() },
      });
      const left = { targetNickname: null, targetWithdrawn: true };
      expect(await shownNames()).toEqual([left, left]);

      const sent = [
        ...(await prisma.userNotification.findMany()),
        ...(await prisma.notificationOutboxEvent.findMany()),
      ];
      expect(sent).not.toEqual([]);
      expect(JSON.stringify(sent)).not.toMatch(/타겟|임시이름/u);
    },
  );

  it('chat message report는 raw body 없이 message pointer만 남기고, 첨부 칸이 든 요청은 접수하지 않는다', async () => {
    await seedDirectThreadWithMessage();
    const target = { targetType: 'CHAT_MESSAGE', targetId: 'report-message', reason: 'SPAM_OR_AD' };

    const refused = await submitProfileReport({ ...target, evidenceAttachmentIds: ['pointer-1'] });
    expect(refused.status).toBe(400);
    await expectNoReportSideEffects();

    const response = await submitProfileReport(target);
    expect(response.status).toBe(201);
    const body = createReportResponseSchema.parse(response.body);

    const reportCase = await prisma.reportCase.findUniqueOrThrow({ where: { id: body.report.id } });
    expect(reportCase.targetMessageId).toBe('report-message');
    expect(JSON.stringify(reportCase.targetSnapshot)).not.toContain(
      'notification이나 report event',
    );
    await expect(reportEventTypes(body.report.id)).resolves.toEqual(INTAKE_EVENT_TYPES);
  });
});
