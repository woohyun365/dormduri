import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import {
  markNotificationReadResponseSchema,
  markNotificationsReadResponseSchema,
  notificationCreatedEventSchema,
  notificationListResponseSchema,
  notificationPayloadSchemaByKind,
  type NotificationCreatedEvent,
} from '@repo/notifications-contract';
import { AuthSessionService } from '../../../src/auth/sessions/auth-session.service.js';
import { ChatService } from '../../../src/chat/application/chat.service.js';
import {
  NOTIFICATION_REALTIME_PUBLISHER,
  type NotificationRealtimePublisherPort,
} from '../../../src/notifications/application/ports/notification-realtime-publisher.port.js';
import { NotificationOutboxDispatcherService } from '../../../src/notifications/outbox/notification-dispatcher.service.js';
import { DEIDENTIFIED_USER_DISPLAY_NAME } from '../../../src/privacy/deidentification/deidentified-display.policy.js';
import { SupportService } from '../../../src/support/application/support.service.js';
import { PrismaService } from '../../../src/platform/database/prisma.service.js';
import { createIntegrationApp } from '../_support/integration-app.js';
import { expectPrismaQueryBudget } from '../_support/integration-query-budget.js';
import {
  createIntegrationDatabaseSandbox,
  truncateIntegrationSchema,
} from '../_support/integration-db.js';
import { authContext } from '../_support/fixtures/auth-context.fixture.js';
import { seedBaseSeasonFixtures } from '../_support/fixtures/reference-data.fixture.js';
import { seedRegisteredAssignedParticipant } from '../_support/fixtures/participants.fixture.js';

type SendConversationMessageRequest = {
  targetUserId: string;
  body: string;
  clientMessageId: string;
};

function makeSendMessageInput(
  body: string,
  clientMessageId: string,
  targetUserId = 'user-b',
): SendConversationMessageRequest {
  return { targetUserId, body, clientMessageId };
}

describe('Notifications integration', () => {
  let prisma: PrismaService;
  let chatService: ChatService;
  let authSessionService: AuthSessionService;
  let supportService: SupportService;
  let dispatcher: NotificationOutboxDispatcherService;
  let publisher: NotificationRealtimePublisherPort;
  let httpServer: Parameters<typeof request>[0];
  let closeApp: (() => Promise<void>) | null = null;
  let cleanupDb: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    const sandbox = await createIntegrationDatabaseSandbox('notifications_integration');
    cleanupDb = sandbox.cleanup;

    const { app, prisma: prismaService } = await createIntegrationApp();
    closeApp = () => app.close();
    httpServer = app.getHttpServer() as Parameters<typeof request>[0];
    prisma = prismaService;
    chatService = app.get(ChatService);
    authSessionService = app.get(AuthSessionService);
    supportService = app.get(SupportService);
    dispatcher = app.get(NotificationOutboxDispatcherService);
    publisher = app.get<NotificationRealtimePublisherPort>(NOTIFICATION_REALTIME_PUBLISHER);
  });

  afterEach(() => {
    vi.restoreAllMocks();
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
      userId: 'user-a',
      participantId: 'participant-a',
      email: 'user-a@kangwon.ac.kr',
      nickname: '유저가',
    });
    await seedRegisteredAssignedParticipant(prisma, {
      userId: 'user-b',
      participantId: 'participant-b',
      email: 'user-b@kangwon.ac.kr',
      nickname: '유저나',
    });
  });

  async function issueAccessToken(userId: string, email: string) {
    const issued = await authSessionService.issueAuthResult(userId, email, false);
    return issued.accessToken;
  }

  /** Stored REPORT_RECEIVED notifications, the oldest first one second apart. */
  async function seedReportNotifications(
    rows: ReadonlyArray<{ id: string; recipientUserId: string }>,
  ) {
    const now = await prisma.getDatabaseNow();
    await prisma.userNotification.createMany({
      data: rows.map(({ id, recipientUserId }, index) => {
        const createdAt = new Date(now.getTime() - (rows.length - index) * 1_000);
        return {
          id,
          recipientUserId,
          kind: 'REPORT_RECEIVED' as const,
          actorType: 'SYSTEM' as const,
          sourceEventKey: `report:report-${id}:received`,
          targetType: 'REPORT' as const,
          targetId: `report-${id}`,
          payload: { status: 'RECEIVED', occurredAt: createdAt.toISOString() },
          createdAt,
        };
      }),
    });
  }

  async function listNotifications(accessToken: string, query: Record<string, string> = {}) {
    const response = await request(httpServer)
      .get('/api/notifications')
      .query(query)
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);
    return notificationListResponseSchema.parse(response.body);
  }

  function createSupportTicket(accessToken: string, subject: string) {
    return request(httpServer)
      .post('/api/support/tickets')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ category: 'BUG', subject, body: '알림에 들어가면 안 되는 문의 본문' })
      .expect(201)
      .then((response) => (response.body as { ticket: { id: string } }).ticket.id);
  }

  /** Publishes the outbox once with a bound publisher and returns what it sent. */
  async function dispatchOnce() {
    const sent: Array<{ recipientUserId: string; event: NotificationCreatedEvent }> = [];
    vi.spyOn(publisher, 'isBound').mockReturnValue(true);
    vi.spyOn(publisher, 'publishNotificationCreated').mockImplementation((input) => {
      sent.push(input);
    });
    const result = await dispatcher.dispatchOnce();
    return { result, sent };
  }

  it('첫 direct 메시지는 recipient 알림과 notification outbox를 생성하고 sender에게는 만들지 않는다', async () => {
    await chatService.sendMessage(
      authContext('user-a'),
      makeSendMessageInput('알림에 저장되면 안 되는 원문', 'notification-first-direct'),
    );
    const thread = await prisma.conversationThread.findFirstOrThrow({ select: { id: true } });

    const notifications = await prisma.userNotification.findMany({
      orderBy: { createdAt: 'asc' },
    });
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({
      recipientUserId: 'user-b',
      actorType: 'USER',
      actorUserId: 'user-a',
      kind: 'CHAT_THREAD_CREATED',
      sourceEventKey: `chat-thread:${thread.id}:created`,
      targetType: 'CHAT_THREAD',
      targetId: thread.id,
    });

    // The payload holds the time only: the thread id sits in the target, and no body, nickname or email is stored.
    expect(() =>
      notificationPayloadSchemaByKind.CHAT_THREAD_CREATED.parse(notifications[0]?.payload),
    ).not.toThrow();

    const outbox = await prisma.notificationOutboxEvent.findMany();
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({
      notificationId: notifications[0]?.id,
      status: 'PENDING',
      publishAttempts: 0,
    });
  });

  it('duplicate clientMessageId retry는 notification을 중복 생성하지 않는다', async () => {
    const input = makeSendMessageInput('같은 논리 전송', 'notification-idempotent-direct');
    await chatService.sendMessage(authContext('user-a'), input);
    await chatService.sendMessage(authContext('user-a'), input);

    expect(await prisma.userNotification.count()).toBe(1);
    expect(await prisma.notificationOutboxEvent.count()).toBe(1);
  });

  it('동시 duplicate clientMessageId retry도 notification을 중복 생성하지 않는다', async () => {
    const input = makeSendMessageInput('동시 같은 논리 전송', 'notification-idempotent-race');

    const results = await Promise.all([
      chatService.sendMessage(authContext('user-a'), input),
      chatService.sendMessage(authContext('user-a'), input),
    ]);

    expect(results[0]?.message.id).toBe(results[1]?.message.id);
    expect(await prisma.userNotification.count()).toBe(1);
    expect(await prisma.notificationOutboxEvent.count()).toBe(1);
  });

  it('send policy rejection은 notification과 outbox ghost row를 남기지 않는다', async () => {
    await prisma.seasonParticipant.update({
      where: { id: 'participant-a' },
      data: {
        dormitoryId: null,
        dormitorySelectionState: 'UNASSIGNED',
      },
    });

    await expect(
      chatService.sendMessage(
        authContext('user-a'),
        makeSendMessageInput('정책 거절 시 알림 생성 금지', 'notification-policy-reject'),
      ),
    ).rejects.toMatchObject({
      response: { code: 'CHAT_MESSAGE_SEND_NOT_ALLOWED' },
    });

    expect(await prisma.conversationThread.count()).toBe(0);
    expect(await prisma.userNotification.count()).toBe(0);
    expect(await prisma.notificationOutboxEvent.count()).toBe(0);
  });

  it('read-all은 authenticated recipient의 unread notification만 일괄 읽음 처리한다', async () => {
    await seedReportNotifications([
      { id: 'notification-read-all-1', recipientUserId: 'user-b' },
      { id: 'notification-read-all-2', recipientUserId: 'user-b' },
      { id: 'notification-read-all-other', recipientUserId: 'user-a' },
    ]);
    const userBToken = await issueAccessToken('user-b', 'user-b@kangwon.ac.kr');

    const response = await request(httpServer)
      .post('/api/notifications/read-all')
      .set('Authorization', `Bearer ${userBToken}`)
      .expect(201);
    const body = markNotificationsReadResponseSchema.parse(response.body);

    expect(body.updatedCount).toBe(2);
    expect(typeof body.readAt).toBe('string');
    await expect(
      prisma.userNotification.count({ where: { recipientUserId: 'user-b', readAt: null } }),
    ).resolves.toBe(0);
    await expect(
      prisma.userNotification.count({ where: { recipientUserId: 'user-a', readAt: null } }),
    ).resolves.toBe(1);
  });

  it('동시 read-all retry는 recipient unread set 안에서 idempotent하게 수렴한다', async () => {
    await seedReportNotifications([
      { id: 'notification-read-all-race-1', recipientUserId: 'user-b' },
      { id: 'notification-read-all-race-2', recipientUserId: 'user-b' },
      { id: 'notification-read-all-race-other', recipientUserId: 'user-a' },
    ]);
    const userBToken = await issueAccessToken('user-b', 'user-b@kangwon.ac.kr');

    const responses = await Promise.all([
      request(httpServer)
        .post('/api/notifications/read-all')
        .set('Authorization', `Bearer ${userBToken}`),
      request(httpServer)
        .post('/api/notifications/read-all')
        .set('Authorization', `Bearer ${userBToken}`),
    ]);
    const bodies = responses.map((response) =>
      markNotificationsReadResponseSchema.parse(response.body),
    );

    expect(responses.map((response) => response.status)).toEqual([201, 201]);
    expect(bodies.map((body) => body.updatedCount).sort((a, b) => a - b)).toEqual([0, 2]);
    expect(bodies.every((body) => typeof body.readAt === 'string')).toBe(true);
    await expect(prisma.userNotification.count()).resolves.toBe(3);
    await expect(
      prisma.userNotification.count({ where: { recipientUserId: 'user-b', readAt: null } }),
    ).resolves.toBe(0);
    await expect(
      prisma.userNotification.count({ where: { recipientUserId: 'user-a', readAt: null } }),
    ).resolves.toBe(1);
  });

  it('notification list와 mark-read는 authenticated recipient scope로 동작한다', async () => {
    await chatService.sendMessage(
      authContext('user-a'),
      makeSendMessageInput('목록 조회 대상', 'notification-list-direct'),
    );
    const userBToken = await issueAccessToken('user-b', 'user-b@kangwon.ac.kr');
    const userAToken = await issueAccessToken('user-a', 'user-a@kangwon.ac.kr');

    const senderList = await request(httpServer)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${userAToken}`);
    expect(senderList.status).toBe(200);
    expect(senderList.body).toMatchObject({ items: [] });

    const recipientList = await expectPrismaQueryBudget(
      prisma,
      'notifications recipient list',
      () =>
        request(httpServer).get('/api/notifications').set('Authorization', `Bearer ${userBToken}`),
      { maxQueries: 12 },
    );
    expect(recipientList.status).toBe(200);
    const recipientListBody = notificationListResponseSchema.parse(recipientList.body);
    const thread = await prisma.conversationThread.findFirstOrThrow({ select: { id: true } });
    expect(recipientListBody).toMatchObject({
      items: [
        {
          kind: 'CHAT_THREAD_CREATED',
          target: { type: 'CHAT_THREAD', id: thread.id },
          sender: { type: 'USER', displayName: '유저가' },
          subject: null,
          readAt: null,
        },
      ],
      pageInfo: { hasNextPage: false, nextCursor: null },
    });
    // The response names the sender by display name only: no member id leaves the API.
    expect(JSON.stringify(recipientListBody)).not.toContain('user-a');
    expect(JSON.stringify(recipientListBody)).not.toContain('user-b');

    const notificationId = recipientListBody.items[0]?.id;
    expect(notificationId).toEqual(expect.any(String));
    if (!notificationId) {
      throw new Error('Expected notification id');
    }

    const senderMarkRead = await request(httpServer)
      .post(`/api/notifications/${notificationId}/read`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(senderMarkRead.status).toBe(404);
    expect(senderMarkRead.body).toMatchObject({ code: 'NOTIFICATION_NOT_FOUND' });
    const stillUnread = await prisma.userNotification.findUniqueOrThrow({
      where: { id: notificationId },
      select: { readAt: true },
    });
    expect(stillUnread.readAt).toBeNull();

    const unreadBefore = await request(httpServer)
      .get('/api/notifications/unread-count')
      .set('Authorization', `Bearer ${userBToken}`);
    expect(unreadBefore.body).toEqual({ unreadCount: 1 });

    const marked = await request(httpServer)
      .post(`/api/notifications/${notificationId}/read`)
      .set('Authorization', `Bearer ${userBToken}`);
    expect(marked.status).toBe(201);
    const markedBody = markNotificationReadResponseSchema.parse(marked.body);
    expect(markedBody.id).toBe(notificationId);

    const unreadAfter = await request(httpServer)
      .get('/api/notifications/unread-count')
      .set('Authorization', `Bearer ${userBToken}`);
    expect(unreadAfter.body).toEqual({ unreadCount: 0 });
  });

  it('동일 notification mark-read retry는 concurrent 호출에서도 같은 read state로 수렴한다', async () => {
    await chatService.sendMessage(
      authContext('user-a'),
      makeSendMessageInput('동시 읽음 처리 대상', 'notification-mark-read-race'),
    );
    const userBToken = await issueAccessToken('user-b', 'user-b@kangwon.ac.kr');
    const notification = await prisma.userNotification.findFirstOrThrow({
      where: { recipientUserId: 'user-b' },
      select: { id: true },
    });

    const responses = await Promise.all([
      request(httpServer)
        .post(`/api/notifications/${notification.id}/read`)
        .set('Authorization', `Bearer ${userBToken}`),
      request(httpServer)
        .post(`/api/notifications/${notification.id}/read`)
        .set('Authorization', `Bearer ${userBToken}`),
    ]);

    expect(responses.map((response) => response.status)).toEqual([201, 201]);
    const bodies = responses.map((response) =>
      markNotificationReadResponseSchema.parse(response.body),
    );
    expect(bodies).toHaveLength(2);
    expect(bodies.every((body) => body.id === notification.id)).toBe(true);
    await expect(prisma.userNotification.count()).resolves.toBe(1);
    await expect(
      prisma.userNotification.count({ where: { recipientUserId: 'user-b', readAt: null } }),
    ).resolves.toBe(0);
  });
  it('문의 접수·운영팀 답변·신고 접수는 사건마다 받은 회원에게 알림 하나를 쓰고 보낸 사람을 서비스·운영팀으로 보인다', async () => {
    const userAToken = await issueAccessToken('user-a', 'user-a@kangwon.ac.kr');
    const ticketId = await createSupportTicket(userAToken, '알림 제목 확인 문의');
    await supportService.replyAsOperator(authContext('user-b'), ticketId, {
      body: '운영팀 답변 본문',
      status: 'WAITING_USER',
    });
    const reportResponse = await request(httpServer)
      .post('/api/reports')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({
        targetType: 'PROFILE',
        targetId: 'user-b',
        reason: 'OTHER',
        detail: '알림에 들어가면 안 되는 신고 상세',
        falseReportDisclaimerAccepted: true,
      })
      .expect(201);
    const reportId = (reportResponse.body as { report: { id: string } }).report.id;

    const stored = await prisma.userNotification.findMany({ orderBy: { createdAt: 'asc' } });
    expect(
      stored.map((row) => [row.recipientUserId, row.kind, row.actorType, row.actorUserId]),
    ).toEqual([
      ['user-a', 'SUPPORT_TICKET_CREATED', 'SYSTEM', null],
      ['user-a', 'SUPPORT_TICKET_REPLIED', 'OPERATOR', null],
      ['user-a', 'REPORT_RECEIVED', 'SYSTEM', null],
    ]);
    // The stored row keeps state and time only; the ticket title is read when the notification is sent.
    const storedText = JSON.stringify(stored);
    for (const secret of ['알림 제목 확인 문의', '알림에 들어가면 안 되는', '운영팀 답변 본문']) {
      expect(storedText).not.toContain(secret);
    }
    await expect(prisma.notificationOutboxEvent.count()).resolves.toBe(3);

    const body = await listNotifications(userAToken);
    const byKind = new Map(body.items.map((item) => [item.kind, item]));
    expect(body.items).toHaveLength(3);
    expect(byKind.get('SUPPORT_TICKET_CREATED')).toMatchObject({
      target: { type: 'SUPPORT_TICKET', id: ticketId },
      sender: { type: 'SYSTEM', displayName: '돔두리' },
      payload: { status: 'OPEN', category: 'BUG' },
      subject: '알림 제목 확인 문의',
    });
    expect(byKind.get('SUPPORT_TICKET_REPLIED')).toMatchObject({
      target: { type: 'SUPPORT_TICKET', id: ticketId },
      sender: { type: 'OPERATOR', displayName: '돔두리 운영팀' },
      payload: { status: 'WAITING_USER' },
      subject: '알림 제목 확인 문의',
    });
    expect(byKind.get('REPORT_RECEIVED')).toMatchObject({
      target: { type: 'REPORT', id: reportId },
      sender: { type: 'SYSTEM', displayName: '돔두리' },
      payload: { status: 'RECEIVED' },
      subject: null,
    });
    expect(JSON.stringify(body)).not.toContain('user-a');
    expect(JSON.stringify(body)).not.toContain('user-b');
  });

  it('답변 둘과 해결은 알림 셋이고, 해결된 문의를 다시 해결해도 늘지 않으며, 다시 열린 문의가 또 해결되면 새 알림이 생긴다', async () => {
    const userAToken = await issueAccessToken('user-a', 'user-a@kangwon.ac.kr');
    const ticketId = await createSupportTicket(userAToken, '두 번 해결되는 문의');
    const resolvedCount = () =>
      prisma.userNotification.count({
        where: { targetId: ticketId, kind: 'SUPPORT_TICKET_REPLIED' },
      });

    for (const body of ['첫 답변', '둘째 답변']) {
      await supportService.replyAsOperator(authContext('user-b'), ticketId, {
        body,
        status: 'WAITING_USER',
      });
    }
    await supportService.resolveAsOperator(authContext('user-b'), ticketId, { status: 'RESOLVED' });
    await expect(resolvedCount()).resolves.toBe(3);

    await supportService.resolveAsOperator(authContext('user-b'), ticketId, { status: 'RESOLVED' });
    await expect(resolvedCount()).resolves.toBe(3);

    await request(httpServer)
      .post(`/api/support/tickets/${ticketId}/messages`)
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ body: '아직 해결되지 않았습니다.' })
      .expect(201);
    await supportService.resolveAsOperator(authContext('user-b'), ticketId, { status: 'RESOLVED' });
    await expect(resolvedCount()).resolves.toBe(4);
    // The created notification and the four replied ones, each with its outbox row.
    await expect(
      prisma.notificationOutboxEvent.count({ where: { notification: { targetId: ticketId } } }),
    ).resolves.toBe(5);
  });

  it('보낸 회원이 탈퇴했거나 계정이 지워졌으면 탈퇴 표시를 쓰고 회원 id를 내보내지 않는다', async () => {
    await chatService.sendMessage(
      authContext('user-a'),
      makeSendMessageInput('탈퇴 표시 대상', 'notification-withdrawn-actor'),
    );
    const userBToken = await issueAccessToken('user-b', 'user-b@kangwon.ac.kr');
    await prisma.userAccount.update({
      where: { id: 'user-a' },
      data: { deletedAt: await prisma.getDatabaseNow() },
    });

    const withdrawn = await listNotifications(userBToken);
    expect(withdrawn.items[0]?.sender).toEqual({
      type: 'USER',
      displayName: DEIDENTIFIED_USER_DISPLAY_NAME,
    });

    // What the foreign key leaves when the sender account row is deleted (ON DELETE SET NULL).
    await prisma.userNotification.updateMany({
      where: { recipientUserId: 'user-b' },
      data: { actorUserId: null },
    });
    const deleted = await listNotifications(userBToken);
    expect(deleted.items[0]?.sender).toEqual({
      type: 'USER',
      displayName: DEIDENTIFIED_USER_DISPLAY_NAME,
    });
    expect(JSON.stringify(deleted)).not.toContain('user-a');
  });

  it('안 읽은 알림 목록은 안 읽은 알림만 최신순으로 주고 다른 목록의 cursor는 받지 않는다', async () => {
    await seedReportNotifications([
      { id: 'notification-unread-1', recipientUserId: 'user-b' },
      { id: 'notification-unread-read', recipientUserId: 'user-b' },
      { id: 'notification-unread-2', recipientUserId: 'user-b' },
      { id: 'notification-unread-other', recipientUserId: 'user-a' },
    ]);
    await prisma.userNotification.update({
      where: { id: 'notification-unread-read' },
      data: { readAt: await prisma.getDatabaseNow() },
    });
    const userBToken = await issueAccessToken('user-b', 'user-b@kangwon.ac.kr');

    const first = await listNotifications(userBToken, { filter: 'UNREAD', limit: '1' });
    expect(first.items.map((item) => item.id)).toEqual(['notification-unread-2']);
    expect(first.pageInfo.hasNextPage).toBe(true);
    const cursor = first.pageInfo.nextCursor;
    if (!cursor) throw new Error('Expected an unread list cursor');

    const second = await listNotifications(userBToken, { filter: 'UNREAD', limit: '1', cursor });
    expect(second.items.map((item) => item.id)).toEqual(['notification-unread-1']);
    expect(second.pageInfo).toEqual({ hasNextPage: false, nextCursor: null });

    const all = await listNotifications(userBToken);
    expect(all.items.map((item) => item.id)).toEqual([
      'notification-unread-2',
      'notification-unread-read',
      'notification-unread-1',
    ]);

    const mixed = await request(httpServer)
      .get('/api/notifications')
      .query({ cursor })
      .set('Authorization', `Bearer ${userBToken}`);
    expect(mixed.status).toBe(400);
    expect(mixed.body).toMatchObject({ code: 'NOTIFICATION_LIST_CURSOR_INVALID' });
  });

  it('목록 다음 page는 최신순으로 겹침·빠짐 없이 이어지고 그 사이 새 알림이 생겨도 밀리지 않는다', async () => {
    await seedReportNotifications([
      { id: 'notification-page-1', recipientUserId: 'user-b' },
      { id: 'notification-page-2', recipientUserId: 'user-b' },
      { id: 'notification-page-3', recipientUserId: 'user-b' },
    ]);
    const userBToken = await issueAccessToken('user-b', 'user-b@kangwon.ac.kr');

    const first = await listNotifications(userBToken, { limit: '2' });
    expect(first.items.map((item) => item.id)).toEqual([
      'notification-page-3',
      'notification-page-2',
    ]);
    const cursor = first.pageInfo.nextCursor;
    if (!cursor) throw new Error('Expected a list cursor');

    // A notification that arrives between the two pages is newer than the cursor and stays on the first page.
    await seedReportNotifications([{ id: 'notification-page-new', recipientUserId: 'user-b' }]);
    await prisma.userNotification.update({
      where: { id: 'notification-page-new' },
      data: { createdAt: await prisma.getDatabaseNow() },
    });

    const second = await listNotifications(userBToken, { limit: '2', cursor });
    expect(second.items.map((item) => item.id)).toEqual(['notification-page-1']);
    expect(second.pageInfo).toEqual({ hasNextPage: false, nextCursor: null });

    const refreshed = await listNotifications(userBToken, { limit: '2' });
    expect(refreshed.items.map((item) => item.id)).toEqual([
      'notification-page-new',
      'notification-page-3',
    ]);
  });

  it('여러 알림 읽음은 본인 알림만 바꾸고 다른 회원의 id와 없는 id를 구분해 알리지 않는다', async () => {
    await seedReportNotifications([
      { id: 'notification-many-1', recipientUserId: 'user-b' },
      { id: 'notification-many-2', recipientUserId: 'user-b' },
      { id: 'notification-many-other', recipientUserId: 'user-a' },
    ]);
    const userBToken = await issueAccessToken('user-b', 'user-b@kangwon.ac.kr');

    const response = await request(httpServer)
      .post('/api/notifications/read')
      .set('Authorization', `Bearer ${userBToken}`)
      .send({
        notificationIds: ['notification-many-1', 'notification-many-other', 'notification-missing'],
      })
      .expect(201);

    expect(markNotificationsReadResponseSchema.parse(response.body).updatedCount).toBe(1);
    const unread = await prisma.userNotification.findMany({
      where: { readAt: null },
      orderBy: { id: 'asc' },
      select: { id: true },
    });
    expect(unread.map((row) => row.id)).toEqual(['notification-many-2', 'notification-many-other']);
  });

  it('발행은 문의 제목을 붙인 event를 받은 회원에게만 보내고 대기열 행을 지운다', async () => {
    const userAToken = await issueAccessToken('user-a', 'user-a@kangwon.ac.kr');
    const ticketId = await createSupportTicket(userAToken, '발행 제목 확인 문의');

    const { result, sent } = await dispatchOnce();

    expect(result).toMatchObject({ claimedCount: 1, publishedCount: 1, failedCount: 0 });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.recipientUserId).toBe('user-a');
    const event = notificationCreatedEventSchema.parse(sent[0]?.event);
    expect(event.payload.notification).toMatchObject({
      kind: 'SUPPORT_TICKET_CREATED',
      target: { type: 'SUPPORT_TICKET', id: ticketId },
      sender: { type: 'SYSTEM', displayName: '돔두리' },
      subject: '발행 제목 확인 문의',
    });
    expect(JSON.stringify(event)).not.toContain('user-a');

    await expect(prisma.notificationOutboxEvent.count()).resolves.toBe(0);
    const stored = await prisma.userNotification.findFirstOrThrow({
      where: { targetId: ticketId },
    });
    expect(JSON.stringify(stored)).not.toContain('발행 제목 확인 문의');
  });
});
