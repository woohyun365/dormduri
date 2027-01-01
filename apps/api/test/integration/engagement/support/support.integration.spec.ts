import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import {
  AUTH_RESTRICTED_SESSION_ACCEPTED,
  AUTH_RESTRICTED_SESSION_HEADER,
} from '@repo/account-contract';
import type { PrismaClient } from '@repo/database/client';
import {
  hideSupportTicketsResponseSchema,
  supportTicketListResponseSchema,
  supportTicketRateLimitErrorSchema,
} from '@repo/shared/support';
import {
  decideSupportAppeal,
  replyToSupportTicket,
  resolveSupportTicket,
} from '@repo/support-data-access';
import { hashPassword } from '#user/auth/credentials/password-hashing/password-hash.js';
import { AuthSessionService } from '#user/auth/sessions/auth-session.service.js';
import {
  SUPPORT_FAQ_CACHE_TTL_MS,
  SupportFaqCache,
} from '#engagement/support/cache/support-faq.cache.js';
import { createIntegrationAdminPrisma } from '#api-test/integration/_support/integration-db.js';
import { resolveIntegrationDatabaseRoleMode } from '#api-test/integration/_support/integration-db-roles.js';
import { seedBaseSeasonFixtures } from '#api-test/integration/_support/fixtures/reference-data.fixture.js';
import { seedRegisteredAssignedParticipant } from '#api-test/integration/_support/fixtures/participants.fixture.js';
import { useIntegrationTestSuite } from '#api-test/integration/_support/integration-suite.js';

const HOUR_MS = 60 * 60_000;
/** The library reads only the id: the backoffice API writes the audit row it names. */
const OPERATOR = { type: 'OPERATOR', auditEventId: 'audit-support-integration' } as const;

interface SupportTicketResponseBody {
  ticket: {
    id: string;
    status: string;
  };
}

interface SupportTicketListResponseBody {
  items: unknown[];
}

interface SupportTicketDetailResponseBody {
  messages: Array<{
    senderType: string;
    body: string;
  }>;
}

interface SupportFaqListResponseBody {
  items: Array<{
    id: string;
    question: string;
  }>;
}

describe('Support integration', () => {
  const suite = useIntegrationTestSuite('support_integration');
  // The app role reads the FAQ and does not write it.
  let admin: PrismaClient;

  beforeAll(() => {
    admin = createIntegrationAdminPrisma(suite.databaseSandbox);
  });

  afterAll(async () => {
    await admin?.$disconnect();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function httpServer() {
    return suite.app.getHttpServer() as Parameters<typeof request>[0];
  }

  function authSessionService() {
    return suite.app.get(AuthSessionService);
  }

  async function answerAsOperator(ticketId: string, body: string) {
    const now = await suite.prisma.getDatabaseNow();
    return suite.prisma.$transaction((tx) =>
      replyToSupportTicket(tx, { ticketId, actor: OPERATOR, body, status: 'WAITING_USER', now }),
    );
  }

  async function resolveAsOperator(ticketId: string, status: 'RESOLVED' | 'CLOSED') {
    const now = await suite.prisma.getDatabaseNow();
    return suite.prisma.$transaction((tx) =>
      resolveSupportTicket(tx, { ticketId, actor: OPERATOR, status, now }),
    );
  }

  /** An appeal against a measure ends only with a decision. */
  async function upholdAsOperator(ticketId: string) {
    const now = await suite.prisma.getDatabaseNow();
    return suite.prisma.$transaction(async (tx) => {
      const { statusChangedAt } = await tx.supportTicket.findUniqueOrThrow({
        where: { id: ticketId },
        select: { statusChangedAt: true },
      });
      return decideSupportAppeal(tx, {
        ticketId,
        actor: OPERATOR,
        now,
        body: '검토 결과 조치를 유지합니다.',
        outcome: 'UPHELD',
        expectedStatusChangedAt: statusChangedAt,
      });
    });
  }

  beforeEach(async () => {
    suite.app.get(SupportFaqCache).clear();
    await seedBaseSeasonFixtures(suite.prisma);
    await seedRegisteredAssignedParticipant(suite.prisma, {
      userId: 'user-a',
      participantId: 'participant-a',
      email: 'user-a@kangwon.ac.kr',
      nickname: '유저가',
    });
    await seedRegisteredAssignedParticipant(suite.prisma, {
      userId: 'user-b',
      participantId: 'participant-b',
      email: 'user-b@kangwon.ac.kr',
      nickname: '유저나',
    });
  });

  async function issueAccessToken(userId: string, email: string) {
    const issued = await authSessionService().issueAuthResult(userId, email, false);
    return issued.accessToken;
  }

  it('사용자는 support ticket을 생성하고 본인 ticket만 list/detail/reply할 수 있다', async () => {
    const userAToken = await issueAccessToken('user-a', 'user-a@kangwon.ac.kr');
    const userBToken = await issueAccessToken('user-b', 'user-b@kangwon.ac.kr');

    const createResponse = await request(httpServer())
      .post('/api/support/tickets')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        category: 'BUG',
        subject: '신고 처리 결과 문의',
        body: '상세 내용은 ticket detail에만 남아야 합니다.',
        emailReplyConsent: true,
      })
      .expect(201);

    const createBody = createResponse.body as SupportTicketResponseBody;
    const ticket = createBody.ticket;
    expect(ticket).toMatchObject({ status: 'OPEN' });
    expect(await suite.prisma.supportTicketMessage.count({ where: { ticketId: ticket.id } })).toBe(
      1,
    );
    expect(await suite.prisma.userNotification.count({ where: { targetId: ticket.id } })).toBe(1);
    expect(await suite.prisma.notificationOutboxEvent.count()).toBe(1);

    const listResponse = await request(httpServer())
      .get('/api/support/tickets')
      .set('Authorization', `Bearer ${userAToken}`)
      .expect(200);
    const listBody = listResponse.body as SupportTicketListResponseBody;
    expect(listBody.items).toHaveLength(1);

    const detailResponse = await request(httpServer())
      .get(`/api/support/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${userAToken}`)
      .expect(200);
    const detailBody = detailResponse.body as SupportTicketDetailResponseBody;
    expect(detailBody.messages[0]).toMatchObject({
      senderType: 'USER',
      body: '상세 내용은 ticket detail에만 남아야 합니다.',
    });

    await request(httpServer())
      .get(`/api/support/tickets/${ticket.id}`)
      .set('Authorization', `Bearer ${userBToken}`)
      .expect(404);

    const replyResponse = await request(httpServer())
      .post(`/api/support/tickets/${ticket.id}/messages`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ body: '추가 설명입니다.' })
      .expect(201);
    const replyBody = replyResponse.body as SupportTicketResponseBody;
    expect(replyBody.ticket.status).toBe('WAITING_OPERATOR');
  });

  describe('조치 이의와 이용이 정지된 회원의 문의', () => {
    async function warn(id: string, targetUserId: string) {
      const now = await suite.prisma.getDatabaseNow();
      await admin.sanction.create({
        data: {
          id,
          targetUserId,
          kind: 'WARNING',
          severity: 'MINOR',
          reason: 'OTHER',
          reportCaseId: 'internal-report',
          seasonId: 'season-integration',
          startsAt: now,
          stepOverrideReason: '운영자만 보는 사유',
          operatorAuditEventId: 'internal-audit',
          createdAt: now,
        },
      });
      return `sanction.${id}`;
    }

    function createTicket(token: string, body: Record<string, unknown>) {
      return request(httpServer())
        .post('/api/support/tickets')
        .set('Authorization', `Bearer ${token}`)
        .set(AUTH_RESTRICTED_SESSION_HEADER, AUTH_RESTRICTED_SESSION_ACCEPTED)
        .send({ subject: '문의 제목', body: '문의 본문', ...body });
    }

    const appeal = (token: string, relatedEntityId?: string) =>
      createTicket(token, { category: 'APPEAL', appealCategory: 'SANCTION', relatedEntityId });

    const suspend = (userId: string) =>
      admin.userAccount.update({ where: { id: userId }, data: { status: 'SUSPENDED' } });

    it('조치 이의는 본인 조치를 가리켜야 하고 조치 하나에 한 번만 받는다', async () => {
      const token = await issueAccessToken('user-a', 'user-a@kangwon.ac.kr');
      const first = await warn('warning-first', 'user-a');
      const second = await warn('warning-second', 'user-a');
      const others = await warn('warning-other', 'user-b');

      expect((await appeal(token).expect(400)).body).toMatchObject({
        code: 'INVALID_REQUEST_BODY',
      });
      expect((await appeal(token, others).expect(404)).body).toMatchObject({
        code: 'SUPPORT_RELATED_ENFORCEMENT_NOTICE_NOT_FOUND',
      });
      const created = (await appeal(token, first).expect(201)).body as SupportTicketResponseBody;
      expect((await appeal(token, first).expect(409)).body).toMatchObject({
        code: 'SUPPORT_APPEAL_ALREADY_SUBMITTED',
      });

      // A decided appeal is still the one appeal of that measure; another measure takes its own.
      await upholdAsOperator(created.ticket.id);
      await appeal(token, first).expect(409);
      await appeal(token, second).expect(201);
      expect(
        await suite.prisma.supportTicket.findMany({
          orderBy: { createdAt: 'asc' },
          select: { requesterUserId: true, relatedEntityId: true },
        }),
      ).toEqual([
        { requesterUserId: 'user-a', relatedEntityId: first },
        { requesterUserId: 'user-a', relatedEntityId: second },
      ]);
    });

    it('같은 조치의 이의 둘이 동시에 오면 하나만 만든다', async () => {
      const token = await issueAccessToken('user-a', 'user-a@kangwon.ac.kr');
      const notice = await warn('warning-race', 'user-a');

      const responses = await Promise.all([appeal(token, notice), appeal(token, notice)]);

      expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
      expect(await suite.prisma.supportTicket.count()).toBe(1);
    });

    it('정지된 회원은 이의와 개인정보 요청만 새로 보내고 전에 보낸 문의는 이어 쓴다', async () => {
      const token = await issueAccessToken('user-a', 'user-a@kangwon.ac.kr');
      const notice = await warn('warning-suspended', 'user-a');
      const earlier = (await createTicket(token, { category: 'BUG' }).expect(201))
        .body as SupportTicketResponseBody;
      await suspend('user-a');

      for (const category of ['BUG', 'ACCOUNT', 'OTHER']) {
        expect((await createTicket(token, { category }).expect(403)).body, category).toMatchObject({
          code: 'SUPPORT_TICKET_CATEGORY_RESTRICTED',
        });
      }
      await appeal(token, notice).expect(201);

      const withSession = (call: request.Test) =>
        call
          .set('Authorization', `Bearer ${token}`)
          .set(AUTH_RESTRICTED_SESSION_HEADER, AUTH_RESTRICTED_SESSION_ACCEPTED);
      await admin.userPasswordCredential.update({
        where: { userId: 'user-a' },
        data: { passwordHash: await hashPassword('Pass1234') },
      });
      await withSession(request(httpServer()).post('/api/users/me/withdrawal-request'))
        .send({ password: 'Pass1234' })
        .expect(201);
      const path = `/api/support/tickets/${earlier.ticket.id}`;
      await withSession(request(httpServer()).post(`${path}/messages`))
        .send({ body: '이어 쓰는 글' })
        .expect(201);
      await withSession(request(httpServer()).patch(`${path}/email-reply-consent`))
        .send({ emailReplyConsent: true })
        .expect(200);
      const detail = (await withSession(request(httpServer()).get(path)).expect(200))
        .body as SupportTicketDetailResponseBody;
      expect(detail.messages.map(({ body }) => body)).toEqual(['문의 본문', '이어 쓰는 글']);
      const list = (
        await withSession(request(httpServer()).get('/api/support/tickets')).expect(200)
      ).body as SupportTicketListResponseBody;
      expect(list.items).toHaveLength(3);
    });

    it('정지된 회원은 닫힌 문의도 목록에서 지우지 못한다', async () => {
      const token = await issueAccessToken('user-a', 'user-a@kangwon.ac.kr');
      const { ticket } = (await createTicket(token, { category: 'BUG' }).expect(201))
        .body as SupportTicketResponseBody;
      await resolveAsOperator(ticket.id, 'CLOSED');
      await suspend('user-a');

      await request(httpServer())
        .post('/api/support/tickets/hide')
        .set('Authorization', `Bearer ${token}`)
        .set(AUTH_RESTRICTED_SESSION_HEADER, AUTH_RESTRICTED_SESSION_ACCEPTED)
        .send({ ticketIds: [ticket.id] })
        .expect(403);

      expect(await suite.prisma.supportTicket.count({ where: { hiddenAt: null } })).toBe(1);
    });

    it('영구정지된 회원도 이의를 보내고, 결정이 나오기 전까지만 글을 더하며, 결정은 본인만 읽는다', async () => {
      const [token, others] = [
        await issueAccessToken('user-a', 'user-a@kangwon.ac.kr'),
        await issueAccessToken('user-b', 'user-b@kangwon.ac.kr'),
      ];
      const notice = await warn('warning-banned', 'user-a');
      await admin.userAccount.update({ where: { id: 'user-a' }, data: { status: 'BANNED' } });
      const { ticket } = (await appeal(token, notice).expect(201))
        .body as SupportTicketResponseBody;
      const path = `/api/support/tickets/${ticket.id}`;
      const as = (reader: string, call: request.Test) =>
        call
          .set('Authorization', `Bearer ${reader}`)
          .set(AUTH_RESTRICTED_SESSION_HEADER, AUTH_RESTRICTED_SESSION_ACCEPTED);
      const add = (body: string) =>
        as(token, request(httpServer()).post(`${path}/messages`)).send({ body });

      await add('결정 전에 더한 글').expect(201);
      await upholdAsOperator(ticket.id);

      expect((await add('결정 뒤에 더한 글').expect(409)).body).toMatchObject({
        code: 'SUPPORT_TICKET_CLOSED',
      });
      const detail = (await as(token, request(httpServer()).get(path)).expect(200))
        .body as SupportTicketDetailResponseBody;
      expect(detail).toMatchObject({
        ticket: { status: 'CLOSED', appealDecision: { outcome: 'UPHELD' } },
      });
      expect(detail.messages.map((message) => [message.senderType, message.body])).toEqual([
        ['USER', '문의 본문'],
        ['USER', '결정 전에 더한 글'],
        ['OPERATOR', '검토 결과 조치를 유지합니다.'],
      ]);
      await as(others, request(httpServer()).get(path)).expect(404);
    });

    it('신고 결과의 이의는 본인이 한 신고만 가리키고, 조치의 이의와 달리 다시 보낼 수 있다', async () => {
      const token = await issueAccessToken('user-a', 'user-a@kangwon.ac.kr');
      const now = await suite.prisma.getDatabaseNow();
      for (const [id, reporterUserId, targetUserId] of [
        ['report-own', 'user-a', 'user-b'],
        ['report-other', 'user-b', 'user-a'],
      ] as const) {
        await admin.reportCase.create({
          data: {
            id,
            reporterUserId,
            targetType: 'PROFILE',
            targetId: targetUserId,
            targetUserId,
            reason: 'OTHER',
            riskTier: 'LOW',
            status: 'RESOLVED',
            resolution: 'NO_ACTION',
            reviewStartedAt: now,
            falseReportDisclaimerAcceptedAt: now,
            targetSnapshot: {},
            receivedAt: now,
            closedAt: now,
            createdAt: now,
          },
        });
      }
      const appealResult = (relatedEntityId?: string) =>
        createTicket(token, {
          category: 'APPEAL',
          appealCategory: 'REPORT_RESULT',
          relatedEntityId,
        });

      await appealResult().expect(400);
      for (const id of ['report-other', 'report-missing']) {
        expect((await appealResult(id).expect(404)).body, id).toMatchObject({
          code: 'SUPPORT_RELATED_REPORT_NOT_FOUND',
        });
      }
      await appealResult('report-own').expect(201);
      await appealResult('report-own').expect(201);
      expect(await suite.prisma.supportTicket.count()).toBe(2);
    });
  });

  it('user preflight 후 operator가 ticket을 close하면 stale append는 최신 status로 fail-closed 한다', async () => {
    const userAToken = await issueAccessToken('user-a', 'user-a@kangwon.ac.kr');

    const createResponse = await request(httpServer())
      .post('/api/support/tickets')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        category: 'BUG',
        subject: 'stale append 문의',
        body: '닫히기 전 사용자가 본 문의입니다.',
        emailReplyConsent: false,
      })
      .expect(201);
    const createBody = createResponse.body as SupportTicketResponseBody;
    const ticketId = createBody.ticket.id;

    await request(httpServer())
      .get(`/api/support/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${userAToken}`)
      .expect(200);

    await resolveAsOperator(ticketId, 'CLOSED');

    await request(httpServer())
      .post(`/api/support/tickets/${ticketId}/messages`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ body: 'preflight 이후 stale follow-up입니다.' })
      .expect(409)
      .expect((response) => {
        expect(response.body).toMatchObject({
          code: 'SUPPORT_TICKET_CLOSED',
          error: '종료된 문의에는 메시지를 추가할 수 없습니다.',
        });
      });

    await expect(suite.prisma.supportTicketMessage.count({ where: { ticketId } })).resolves.toBe(1);
    const closedTicket = await suite.prisma.supportTicket.findUniqueOrThrow({
      where: { id: ticketId },
      select: { status: true, closedAt: true },
    });
    expect(closedTicket.status).toBe('CLOSED');
    expect(closedTicket.closedAt).toBeInstanceOf(Date);
    // The receipt alone: the backoffice API writes the notification of a close.
    await expect(
      suite.prisma.userNotification.count({ where: { targetId: ticketId } }),
    ).resolves.toBe(1);
    await expect(
      suite.prisma.notificationOutboxEvent.count({
        where: { notification: { targetId: ticketId } },
      }),
    ).resolves.toBe(1);
  });

  function createTicket(accessToken: string, body: Record<string, unknown> = {}) {
    return request(httpServer())
      .post('/api/support/tickets')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ category: 'BUG', subject: '문의', body: '문의 본문', ...body });
  }

  async function seedPastTickets(requesterUserId: string, minutesAgo: readonly number[]) {
    const now = await suite.prisma.getDatabaseNow();
    const createdAts = minutesAgo.map((minutes) => new Date(now.getTime() - minutes * 60_000));
    await admin.supportTicket.createMany({
      data: createdAts.map((createdAt) => ({
        requesterUserId,
        category: 'BUG' as const,
        subject: '지난 문의',
        createdAt,
      })),
    });
    return createdAts;
  }

  function expectRateLimited(response: request.Response, leavesAt: Date) {
    expect(response.status, JSON.stringify(response.body)).toBe(429);
    expect(supportTicketRateLimitErrorSchema.parse(response.body)).toEqual({
      code: 'SUPPORT_TICKET_RATE_LIMITED',
      retryAt: leavesAt.toISOString(),
    });
    const retryAfterSeconds = Number(response.headers['retry-after']);
    expect(retryAfterSeconds).toBeGreaterThan(0);
    expect(retryAfterSeconds).toBeLessThanOrEqual(
      Math.ceil((leavesAt.getTime() - Date.now()) / 1000) + 5,
    );
  }

  it('개인정보 요청 분류와 FAQ 출발 id를 저장하고 분류로 다시 읽는다', async () => {
    await admin.supportFaqArticle.createMany({
      data: [
        { id: 'faq-open', category: 'OTHER', question: '질문', answer: '답변', published: true },
        { id: 'faq-down', category: 'OTHER', question: '질문', answer: '답변', published: false },
      ],
    });
    const token = await issueAccessToken('user-a', 'user-a@kangwon.ac.kr');

    for (const [sourceFaqArticleId, saved] of [
      ['faq-open', 'faq-open'],
      ['faq-down', null],
      ['faq-gone', null],
    ] as const) {
      const response = await createTicket(token, {
        category: 'PRIVACY_REQUEST',
        sourceFaqArticleId,
      }).expect(201);
      const { ticket } = response.body as SupportTicketResponseBody;
      await expect(
        admin.supportTicket.findUniqueOrThrow({
          where: { id: ticket.id },
          select: { category: true, sourceFaqArticleId: true },
        }),
      ).resolves.toEqual({ category: 'PRIVACY_REQUEST', sourceFaqArticleId: saved });
    }

    const list = await request(httpServer())
      .get('/api/support/tickets?category=PRIVACY_REQUEST')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect((list.body as SupportTicketListResponseBody).items).toHaveLength(3);

    // Deleting the article keeps the ticket and empties where it came from.
    await admin.supportFaqArticle.delete({ where: { id: 'faq-open' } });
    expect(await admin.supportTicket.count({ where: { sourceFaqArticleId: null } })).toBe(3);
  });

  it('모르는 분류와 FAQ 위치는 400으로 거절하고 문의를 만들지 않는다', async () => {
    const token = await issueAccessToken('user-a', 'user-a@kangwon.ac.kr');

    const created = await createTicket(token, { category: 'UNKNOWN' });
    expect([created.status, (created.body as { code: string }).code]).toEqual([
      400,
      'INVALID_REQUEST_BODY',
    ]);
    expect(await admin.supportTicket.count()).toBe(0);

    const list = await request(httpServer())
      .get('/api/support/tickets?category=UNKNOWN')
      .set('Authorization', `Bearer ${token}`);
    expect([list.status, (list.body as { code: string }).code]).toEqual([
      400,
      'INVALID_SUPPORT_TICKET_QUERY',
    ]);

    for (const query of ['category=UNKNOWN', 'surface=UNKNOWN']) {
      const response = await request(httpServer()).get(`/api/support/faq?${query}`);
      expect([query, response.status, (response.body as { code: string }).code]).toEqual([
        query,
        400,
        'INVALID_SUPPORT_FAQ_QUERY',
      ]);
    }
  });

  describe('문의 작성 빈도', () => {
    it('한 시간에 다섯 건까지 받고, 이어 쓰기와 다른 회원의 문의는 세지 않는다', async () => {
      const userAToken = await issueAccessToken('user-a', 'user-a@kangwon.ac.kr');
      const userBToken = await issueAccessToken('user-b', 'user-b@kangwon.ac.kr');
      // The oldest one has left the hour.
      const past = await seedPastTickets('user-a', [10, 20, 30, 50, 61]);

      const fifth = await createTicket(userAToken).expect(201);
      expectRateLimited(await createTicket(userAToken), new Date(past[3]!.getTime() + HOUR_MS));
      expect(await admin.supportTicket.count({ where: { requesterUserId: 'user-a' } })).toBe(6);

      const { ticket } = fifth.body as SupportTicketResponseBody;
      await request(httpServer())
        .post(`/api/support/tickets/${ticket.id}/messages`)
        .set('Authorization', `Bearer ${userAToken}`)
        .send({ body: '이어 쓰는 내용' })
        .expect(201);
      await createTicket(userBToken).expect(201);
    });

    it('24시간에 열 건까지 받는다', async () => {
      const token = await issueAccessToken('user-a', 'user-a@kangwon.ac.kr');
      const past = await seedPastTickets(
        'user-a',
        [90, 120, 180, 240, 300, 360, 420, 480, 1380, 1441],
      );

      await createTicket(token).expect(201);
      expectRateLimited(await createTicket(token), new Date(past[8]!.getTime() + 24 * HOUR_MS));
    });

    it('두 한도가 함께 차면 더 늦은 시각을 알린다', async () => {
      const token = await issueAccessToken('user-a', 'user-a@kangwon.ac.kr');
      const past = await seedPastTickets('user-a', [5, 10, 15, 20, 30, 120, 180, 240, 300, 600]);

      const response = await createTicket(token);
      const dayLeavesAt = new Date(past[9]!.getTime() + 24 * HOUR_MS);
      expect(supportTicketRateLimitErrorSchema.parse(response.body).retryAt).toBe(
        dayLeavesAt.toISOString(),
      );
    });

    it('같은 회원이 겹쳐 보내도 한도를 넘지 않고, 다른 회원의 겹친 문의는 모두 받는다', async () => {
      const userAToken = await issueAccessToken('user-a', 'user-a@kangwon.ac.kr');
      const userBToken = await issueAccessToken('user-b', 'user-b@kangwon.ac.kr');
      await seedPastTickets('user-a', [10, 20, 30, 40]);

      const own = await Promise.all([1, 2, 3].map(() => createTicket(userAToken)));
      expect(own.map((response) => response.status).sort()).toEqual([201, 429, 429]);
      expect(await admin.supportTicket.count({ where: { requesterUserId: 'user-a' } })).toBe(5);

      await admin.supportTicket.deleteMany();
      const others = await Promise.all([createTicket(userAToken), createTicket(userBToken)]);
      expect(others.map((response) => response.status)).toEqual([201, 201]);
    });
  });

  describe('이어 쓰기 빈도', () => {
    /** A ticket from two days ago with replies written these minutes ago. Its first message carries the ticket's time. */
    async function seedTicketWithReplies(requesterUserId: string, minutesAgo: readonly number[]) {
      const [ticketAt] = await seedPastTickets(requesterUserId, [2 * 24 * 60]);
      const { id } = await admin.supportTicket.findFirstOrThrow({
        where: { requesterUserId, createdAt: ticketAt! },
      });
      const now = await suite.prisma.getDatabaseNow();
      const createdAts = minutesAgo.map((minutes) => new Date(now.getTime() - minutes * 60_000));
      await admin.supportTicketMessage.createMany({
        data: [ticketAt!, ...createdAts].map((createdAt) => ({
          ticketId: id,
          senderType: 'USER' as const,
          senderUserId: requesterUserId,
          body: '지난 글',
          createdAt,
        })),
      });
      return { ticketId: id, createdAts };
    }

    const minutes = (count: number, from: number, step: number) =>
      Array.from({ length: count }, (_, index) => from + index * step);

    function reply(accessToken: string, ticketId: string) {
      return request(httpServer())
        .post(`/api/support/tickets/${ticketId}/messages`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ body: '이어 쓰는 내용' });
    }

    it('한 시간 한도는 모든 문의의 답글을 합쳐 세고, 문의의 첫 글과 다른 회원의 답글은 세지 않는다', async () => {
      const userAToken = await issueAccessToken('user-a', 'user-a@kangwon.ac.kr');
      const userBToken = await issueAccessToken('user-b', 'user-b@kangwon.ac.kr');
      const first = await seedTicketWithReplies('user-a', minutes(10, 31, 1));
      const second = await seedTicketWithReplies('user-a', [...minutes(9, 5, 1), 61]);
      // A new ticket's own first message takes no place.
      await createTicket(userAToken).expect(201);
      const others = await seedTicketWithReplies('user-b', []);

      await reply(userAToken, first.ticketId).expect(201);
      expectRateLimited(
        await reply(userAToken, second.ticketId),
        new Date(first.createdAts[9]!.getTime() + HOUR_MS),
      );
      expect(await admin.supportTicketMessage.count({ where: { ticketId: second.ticketId } })).toBe(
        11,
      );
      await reply(userBToken, others.ticketId).expect(201);
      await createTicket(userAToken).expect(201);
    });

    it('24시간 한도가 차면 가장 먼저 쓴 답글이 빠지는 시각을 알린다', async () => {
      const token = await issueAccessToken('user-a', 'user-a@kangwon.ac.kr');
      const { ticketId, createdAts } = await seedTicketWithReplies('user-a', [
        ...minutes(49, 70, 20),
        1441,
      ]);

      await reply(token, ticketId).expect(201);
      expectRateLimited(
        await reply(token, ticketId),
        new Date(createdAts[48]!.getTime() + 24 * HOUR_MS),
      );
    });

    it('같은 회원이 겹쳐 보내도 한도를 넘지 않는다', async () => {
      const token = await issueAccessToken('user-a', 'user-a@kangwon.ac.kr');
      const first = await seedTicketWithReplies('user-a', minutes(19, 5, 1));
      const second = await seedTicketWithReplies('user-a', []);

      const own = await Promise.all(
        [first, second, first].map(({ ticketId }) => reply(token, ticketId)),
      );

      expect(own.map((response) => response.status).sort()).toEqual([201, 429, 429]);
    });
  });

  it('상태를 쓸 때마다 같은 값이어도 상태가 바뀐 시각을 새로 남긴다', async () => {
    const token = await issueAccessToken('user-a', 'user-a@kangwon.ac.kr');
    const longAgo = new Date('2026-01-01T00:00:00.000Z');
    const statusChangedAt = async (id: string) =>
      (await admin.supportTicket.findUniqueOrThrow({ where: { id } })).statusChangedAt;
    const age = (id: string) =>
      admin.supportTicket.update({ where: { id }, data: { statusChangedAt: longAgo } });

    const created = await createTicket(token).expect(201);
    const { id } = (created.body as SupportTicketResponseBody).ticket;
    const row = await admin.supportTicket.findUniqueOrThrow({ where: { id } });
    expect(row.statusChangedAt).toEqual(row.createdAt);

    // OPEN to WAITING_OPERATOR, then WAITING_OPERATOR again.
    for (let write = 0; write < 2; write += 1) {
      await age(id);
      await request(httpServer())
        .post(`/api/support/tickets/${id}/messages`)
        .set('Authorization', `Bearer ${token}`)
        .send({ body: '이어 쓰는 내용' })
        .expect(201);
      expect((await statusChangedAt(id)).getTime()).toBeGreaterThan(longAgo.getTime());
    }

    // WAITING_OPERATOR to WAITING_USER, then WAITING_USER again.
    for (let write = 0; write < 2; write += 1) {
      await age(id);
      await answerAsOperator(id, '운영자 답변');
      expect((await statusChangedAt(id)).getTime()).toBeGreaterThan(longAgo.getTime());
    }

    await age(id);
    await resolveAsOperator(id, 'CLOSED');
    expect((await statusChangedAt(id)).getTime()).toBeGreaterThan(longAgo.getTime());

    // Turning the email copy on or off is not a status write.
    for (const emailReplyConsent of [true, false]) {
      await age(id);
      await request(httpServer())
        .patch(`/api/support/tickets/${id}/email-reply-consent`)
        .set('Authorization', `Bearer ${token}`)
        .send({ emailReplyConsent })
        .expect(200);
      expect(await statusChangedAt(id)).toEqual(longAgo);
    }
  });

  it('메일 답변은 본인 문의에서만 끄고 다시 켤 수 있고, 닫힌 문의도 받는다', async () => {
    const userAToken = await issueAccessToken('user-a', 'user-a@kangwon.ac.kr');
    const userBToken = await issueAccessToken('user-b', 'user-b@kangwon.ac.kr');
    const created = await createTicket(userAToken, { emailReplyConsent: true }).expect(201);
    const { id } = (created.body as SupportTicketResponseBody).ticket;
    const consent = async () =>
      (await admin.supportTicket.findUniqueOrThrow({ where: { id } })).emailReplyConsent;
    const send = (token: string, body: object) =>
      request(httpServer())
        .patch(`/api/support/tickets/${id}/email-reply-consent`)
        .set('Authorization', `Bearer ${token}`)
        .send(body);

    // Each value twice: the same value again is the same answer.
    const setBothWays = async (status: string) => {
      for (const emailReplyConsent of [false, false, true, true]) {
        const response = await send(userAToken, { emailReplyConsent }).expect(200);
        expect(response.body).toMatchObject({ ticket: { id, status, emailReplyConsent } });
        expect(await consent()).toBe(emailReplyConsent);

        const other = await send(userBToken, { emailReplyConsent: !emailReplyConsent }).expect(404);
        expect(other.body).toMatchObject({ code: 'SUPPORT_TICKET_NOT_FOUND' });
        expect(await consent()).toBe(emailReplyConsent);
      }
    };
    await setBothWays('OPEN');
    await send(userAToken, {}).expect(400);
    await send(userAToken, { emailReplyConsent: false, status: 'CLOSED' }).expect(400);
    expect(await consent()).toBe(true);

    await admin.supportTicket.update({
      where: { id },
      data: { status: 'CLOSED', closedAt: new Date('2026-12-01T00:00:00.000Z') },
    });
    await setBothWays('CLOSED');
  });

  describe('목록 나누기와 지우기', () => {
    const STATUSES = ['OPEN', 'WAITING_OPERATOR', 'WAITING_USER', 'RESOLVED', 'CLOSED'] as const;
    let token: string;

    beforeEach(async () => {
      token = await issueAccessToken('user-a', 'user-a@kangwon.ac.kr');
    });

    /** Tickets by id, the first the newest. */
    async function seed(
      tickets: Record<string, (typeof STATUSES)[number]>,
      requesterUserId = 'user-a',
    ) {
      const now = await suite.prisma.getDatabaseNow();
      await admin.supportTicket.createMany({
        data: Object.entries(tickets).map(([id, status], index) => ({
          id,
          requesterUserId,
          category: 'BUG' as const,
          subject: id,
          status,
          closedAt: status === 'CLOSED' ? now : null,
          lastMessageAt: new Date(now.getTime() - index * 60_000),
        })),
      });
    }

    async function list(query: Record<string, string> = {}) {
      const response = await request(httpServer())
        .get('/api/support/tickets')
        .query(query)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      const body = supportTicketListResponseSchema.parse(response.body);
      return { ids: body.items.map(({ id }) => id), nextCursor: body.pageInfo.nextCursor };
    }

    const hide = (ticketIds: string[]) =>
      request(httpServer())
        .post('/api/support/tickets/hide')
        .set('Authorization', `Bearer ${token}`)
        .send({ ticketIds });

    const hidden = async () =>
      (
        await admin.supportTicket.findMany({
          where: { hiddenAt: { not: null } },
          orderBy: { id: 'asc' },
          select: { id: true },
        })
      ).map(({ id }) => id);

    it('닫힌 것과 그 밖의 상태를 따로 읽고, 묶음마다 이어 읽는다', async () => {
      await seed({
        'closed-1': 'CLOSED',
        open: 'OPEN',
        'closed-2': 'CLOSED',
        'waiting-operator': 'WAITING_OPERATOR',
        resolved: 'RESOLVED',
        'closed-3': 'CLOSED',
        'waiting-user': 'WAITING_USER',
      });

      expect((await list({ group: 'ACTIVE' })).ids).toEqual([
        'open',
        'waiting-operator',
        'resolved',
        'waiting-user',
      ]);
      const first = await list({ group: 'CLOSED', limit: '2' });
      expect(first.ids).toEqual(['closed-1', 'closed-2']);
      await expect(
        list({ group: 'CLOSED', limit: '2', cursor: first.nextCursor! }),
      ).resolves.toEqual({ ids: ['closed-3'], nextCursor: null });
      // The Web before the groups asks without one.
      expect((await list()).ids).toHaveLength(7);
      await request(httpServer())
        .get('/api/support/tickets')
        .query({ group: 'RESOLVED' })
        .set('Authorization', `Bearer ${token}`)
        .expect(400);
    });

    it('고른 닫힌 문의만 목록에서 빠지고, 주소와 기록은 남는다', async () => {
      await seed({ 'closed-1': 'CLOSED', 'closed-2': 'CLOSED', open: 'OPEN' });

      const response = await hide(['closed-1']).expect(201);
      expect(hideSupportTicketsResponseSchema.parse(response.body)).toEqual({ hiddenCount: 1 });

      expect((await list({ group: 'CLOSED' })).ids).toEqual(['closed-2']);
      expect((await list()).ids).toEqual(['closed-2', 'open']);
      const detail = await request(httpServer())
        .get('/api/support/tickets/closed-1')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(detail.body).toMatchObject({ ticket: { id: 'closed-1', status: 'CLOSED' } });
      // The same request again finds nothing left to hide, and the time of the first stays.
      const { hiddenAt } = await admin.supportTicket.findUniqueOrThrow({
        where: { id: 'closed-1' },
      });
      await expect(hide(['closed-1']).expect(201)).resolves.toMatchObject({
        body: { hiddenCount: 0 },
      });
      await expect(
        admin.supportTicket.findUniqueOrThrow({ where: { id: 'closed-1' } }),
      ).resolves.toMatchObject({ hiddenAt });
    });

    it.each(STATUSES.filter((status) => status !== 'CLOSED'))(
      '닫히지 않은 문의(%s)가 섞이면 하나도 지우지 않는다',
      async (status) => {
        await seed({ 'closed-1': 'CLOSED', open: status });

        expect((await hide(['closed-1', 'open']).expect(409)).body).toMatchObject({
          code: 'SUPPORT_TICKET_NOT_CLOSED',
        });
        await expect(hidden()).resolves.toEqual([]);
      },
    );

    it('다른 회원의 문의와 없는 문의는 바꾸지 않고, 있는지도 알리지 않는다', async () => {
      await seed({ 'closed-1': 'CLOSED' });
      await seed({ 'other-closed': 'CLOSED', 'other-open': 'OPEN' }, 'user-b');

      await expect(
        hide(['closed-1', 'other-closed', 'other-open', 'none']).expect(201),
      ).resolves.toMatchObject({ body: { hiddenCount: 1 } });
      await expect(hidden()).resolves.toEqual(['closed-1']);
    });

    it('고른 것이 없거나 50건을 넘으면 거절한다', async () => {
      await hide([]).expect(400);
      await hide(Array.from({ length: 51 }, (_, index) => `ticket-${index}`)).expect(400);
    });
  });

  it('FAQ API는 Support Center에 배치된 published article만 반환한다', async () => {
    await admin.supportFaqArticle.createMany({
      data: [
        {
          id: 'faq-public',
          category: 'OTHER',
          question: '공개 질문',
          answer: '공개 답변',
          published: true,
          sortOrder: 1,
        },
        {
          id: 'faq-hidden',
          category: 'OTHER',
          question: '비공개 질문',
          answer: '비공개 답변',
          published: false,
          sortOrder: 2,
        },
        {
          id: 'faq-unplaced',
          category: 'OTHER',
          question: '미배치 질문',
          answer: '미배치 답변',
          published: true,
          sortOrder: 3,
        },
      ],
    });
    await admin.supportFaqPlacement.createMany({
      data: [
        {
          articleId: 'faq-public',
          surface: 'SUPPORT_CENTER',
          sortOrder: 1,
        },
        {
          articleId: 'faq-hidden',
          surface: 'SUPPORT_CENTER',
          sortOrder: 2,
        },
      ],
    });

    const listResponse = await request(httpServer()).get('/api/support/faq').expect(200);
    const listBody = listResponse.body as SupportFaqListResponseBody;
    expect(listBody.items).toEqual([
      expect.objectContaining({ id: 'faq-public', question: '공개 질문' }),
    ]);

    await request(httpServer()).get('/api/support/faq/faq-hidden').expect(404);
    await request(httpServer()).get('/api/support/faq/faq-unplaced').expect(404);
  });

  it('FAQ API는 Support Center placement 순서와 category filter를 적용한다', async () => {
    await admin.supportFaqArticle.createMany({
      data: [
        {
          id: 'faq-support-second',
          category: 'OTHER',
          question: '지원센터 두 번째 질문',
          answer: '지원센터 두 번째 답변',
          published: true,
          sortOrder: 200,
        },
        {
          id: 'faq-support-first',
          category: 'SEASON',
          question: '지원센터 첫 번째 질문',
          answer: '지원센터 첫 번째 답변',
          published: true,
          sortOrder: 100,
        },
        {
          id: 'faq-unplaced',
          category: 'OTHER',
          question: '미배치 질문',
          answer: '미배치 답변',
          published: true,
          sortOrder: 1,
        },
        {
          id: 'faq-support-hidden',
          category: 'OTHER',
          question: '비공개 지원센터 질문',
          answer: '비공개 지원센터 답변',
          published: false,
          sortOrder: 1,
        },
      ],
    });
    await admin.supportFaqPlacement.createMany({
      data: [
        {
          articleId: 'faq-support-second',
          surface: 'SUPPORT_CENTER',
          sortOrder: 20,
        },
        {
          articleId: 'faq-support-first',
          surface: 'SUPPORT_CENTER',
          sortOrder: 10,
        },
        {
          articleId: 'faq-support-hidden',
          surface: 'SUPPORT_CENTER',
          sortOrder: 1,
        },
      ],
    });

    const listResponse = await request(httpServer()).get('/api/support/faq').expect(200);
    const listBody = listResponse.body as SupportFaqListResponseBody;
    expect(listBody.items).toEqual([
      expect.objectContaining({ id: 'faq-support-first' }),
      expect.objectContaining({ id: 'faq-support-second' }),
    ]);

    const filteredResponse = await request(httpServer())
      .get('/api/support/faq?category=OTHER')
      .expect(200);
    const filteredBody = filteredResponse.body as SupportFaqListResponseBody;
    expect(filteredBody.items).toEqual([
      expect.objectContaining({
        id: 'faq-support-second',
        question: '지원센터 두 번째 질문',
      }),
    ]);
  });

  it('FAQ API는 위치를 적으면 그 위치에 놓인 문안만 그 순서로 준다', async () => {
    await admin.supportFaqArticle.createMany({
      data: ['faq-both', 'faq-landing', 'faq-center'].map((id) => ({
        id,
        category: 'OTHER' as const,
        question: `${id} 질문`,
        answer: `${id} 답변`,
        published: true,
      })),
    });
    await admin.supportFaqPlacement.createMany({
      data: [
        { articleId: 'faq-both', surface: 'LANDING', sortOrder: 20 },
        { articleId: 'faq-landing', surface: 'LANDING', sortOrder: 10 },
        { articleId: 'faq-both', surface: 'SUPPORT_CENTER', sortOrder: 10 },
        { articleId: 'faq-center', surface: 'SUPPORT_CENTER', sortOrder: 20 },
      ],
    });
    const ids = async (query: string) => {
      const response = await request(httpServer()).get(`/api/support/faq${query}`).expect(200);
      return (response.body as SupportFaqListResponseBody).items.map((item) => item.id);
    };

    expect(await ids('?surface=LANDING')).toEqual(['faq-landing', 'faq-both']);
    expect(await ids('?surface=SUPPORT_CENTER')).toEqual(['faq-both', 'faq-center']);
    expect(await ids('')).toEqual(['faq-both', 'faq-center']);
    // The question page belongs to the support center.
    await request(httpServer()).get('/api/support/faq/faq-both').expect(200);
    await request(httpServer()).get('/api/support/faq/faq-landing').expect(404);
  });

  it('고친 FAQ는 30초 안에는 앞 답이 보일 수 있고 30초가 지나면 새 답이 보인다', async () => {
    const monotonicNow = performance.now.bind(performance);
    let elapsedMs = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => monotonicNow() + elapsedMs);
    await admin.supportFaqArticle.create({
      data: {
        id: 'faq-edited',
        category: 'OTHER',
        question: '처음 질문',
        answer: '처음 답변',
        published: true,
        placements: { create: { surface: 'SUPPORT_CENTER', sortOrder: 1 } },
      },
    });
    const question = async () => {
      const response = await request(httpServer()).get('/api/support/faq').expect(200);
      return (response.body as SupportFaqListResponseBody).items[0]?.question;
    };

    expect(await question()).toBe('처음 질문');
    await admin.supportFaqArticle.update({
      where: { id: 'faq-edited' },
      data: { question: '고친 질문' },
    });
    expect(await question()).toBe('처음 질문');

    elapsedMs = SUPPORT_FAQ_CACHE_TTL_MS;
    expect(await question()).toBe('고친 질문');

    // An article taken down goes away the same way.
    await request(httpServer()).get('/api/support/faq/faq-edited').expect(200);
    await admin.supportFaqArticle.update({
      where: { id: 'faq-edited' },
      data: { published: false },
    });
    elapsedMs += SUPPORT_FAQ_CACHE_TTL_MS;
    await request(httpServer()).get('/api/support/faq/faq-edited').expect(404);
    expect(await question()).toBeUndefined();
  });

  it.skipIf(resolveIntegrationDatabaseRoleMode() !== 'separated')(
    '사용자 API의 DB 권한은 FAQ를 읽기만 하고 쓰지 못한다',
    async () => {
      const article = { category: 'OTHER' as const, question: '질문', answer: '답변' };
      await admin.supportFaqArticle.create({ data: { id: 'faq-1', ...article } });

      await expect(suite.prisma.supportFaqArticle.count()).resolves.toBe(1);
      await expect(suite.prisma.supportFaqPlacement.count()).resolves.toBe(0);
      for (const write of [
        () => suite.prisma.supportFaqArticle.create({ data: article }),
        () => suite.prisma.supportFaqArticle.updateMany({ data: { published: true } }),
        () => suite.prisma.supportFaqArticle.deleteMany(),
        () =>
          suite.prisma.supportFaqPlacement.create({
            data: { articleId: 'faq-1', surface: 'LANDING' },
          }),
      ]) {
        await expect(write()).rejects.toThrow(/permission denied/);
      }
    },
  );
});
