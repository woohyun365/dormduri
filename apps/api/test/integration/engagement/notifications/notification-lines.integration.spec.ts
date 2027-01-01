import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  hideNotificationsResponseSchema,
  markNotificationsReadResponseSchema,
  notificationListResponseSchema,
  notificationUnreadCountResponseSchema,
  type NotificationListResponse,
} from '@repo/notifications-contract';
import { reportListResponseSchema } from '@repo/safety-contract';
import type { Prisma } from '@repo/database/client';
import { notificationSourceEventKeys } from '@repo/notifications-data-access';
import { replyToSupportTicket } from '@repo/support-data-access';
import { AuthSessionService } from '#user/auth/sessions/auth-session.service.js';
import {
  NOTIFICATION_WRITER,
  type NotificationWriterPort,
} from '#engagement/notifications/application/ports/notification-writer.port.js';
import { PrismaService } from '#platform/database/prisma.service.js';
import { createIntegrationApp } from '#api-test/integration/_support/integration-app.js';
import {
  createIntegrationDatabaseSandbox,
  truncateIntegrationSchema,
} from '#api-test/integration/_support/integration-db.js';
import { seedBaseSeasonFixtures } from '#api-test/integration/_support/fixtures/reference-data.fixture.js';
import { seedRegisteredAssignedParticipant } from '#api-test/integration/_support/fixtures/participants.fixture.js';

const payloads = {
  SUPPORT_TICKET_CREATED: { status: 'OPEN', category: 'BUG' },
  SUPPORT_TICKET_REPLIED: { status: 'WAITING_USER' },
  REPORT_RECEIVED: { status: 'RECEIVED' },
  REPORT_RESOLVED: { status: 'RESOLVED', outcome: 'NO_ACTION' },
  ENFORCEMENT_APPLIED: { enforcement: 'WARNING', reason: 'SPAM_OR_AD' },
  ENFORCEMENT_LIFTED: { enforcement: 'WARNING', accountReopened: false },
} as const;
type SeededKind = keyof typeof payloads;

const targetTypeOf = (kind: SeededKind) =>
  kind.startsWith('SUPPORT')
    ? 'SUPPORT_TICKET'
    : kind.startsWith('REPORT')
      ? 'REPORT'
      : 'ENFORCEMENT';

/** The inbox by line (docs/policies/notification-inbox.md NI-R18), read and marked over HTTP. */
describe('Notification lines integration', () => {
  let prisma: PrismaService;
  let authSessionService: AuthSessionService;
  let notificationWriter: NotificationWriterPort;
  let httpServer: Parameters<typeof request>[0];
  let closeApp: (() => Promise<void>) | null = null;
  let cleanupDb: (() => Promise<void>) | null = null;
  let start: Date;
  let token: string;

  beforeAll(async () => {
    const sandbox = await createIntegrationDatabaseSandbox('notification_lines_integration');
    cleanupDb = sandbox.cleanup;
    const { app, prisma: prismaService } = await createIntegrationApp();
    closeApp = () => app.close();
    httpServer = app.getHttpServer() as Parameters<typeof request>[0];
    prisma = prismaService;
    authSessionService = app.get(AuthSessionService);
    notificationWriter = app.get<NotificationWriterPort>(NOTIFICATION_WRITER);
  });

  afterAll(async () => {
    await closeApp?.();
    await cleanupDb?.();
  });

  beforeEach(async () => {
    await truncateIntegrationSchema(prisma);
    await seedBaseSeasonFixtures(prisma);
    for (const [name, nickname] of [
      ['a', '유저가'],
      ['b', '유저나'],
    ] as const) {
      await seedRegisteredAssignedParticipant(prisma, {
        userId: `user-${name}`,
        participantId: `participant-${name}`,
        email: `user-${name}@kangwon.ac.kr`,
        nickname,
      });
    }
    start = new Date((await prisma.getDatabaseNow()).getTime() - 60_000);
    token = (await authSessionService.issueAuthResult('user-a', 'user-a@kangwon.ac.kr', false))
      .accessToken;
  });

  /** One stored notification `second` seconds after the start of the test's minute. */
  function row(
    second: number,
    kind: SeededKind,
    targetId: string,
    more: Partial<Prisma.UserNotificationCreateManyInput> = {},
  ): Prisma.UserNotificationCreateManyInput {
    const createdAt = new Date(start.getTime() + second * 1_000);
    return {
      id: `n${String(second).padStart(2, '0')}`,
      recipientUserId: 'user-a',
      kind,
      actorType: 'OPERATOR',
      sourceEventKey: `${kind}:${second}`,
      targetType: targetTypeOf(kind),
      targetId,
      payload: { ...payloads[kind], occurredAt: createdAt.toISOString() },
      createdAt,
      ...more,
    };
  }
  const store = (rows: Prisma.UserNotificationCreateManyInput[]) =>
    prisma.userNotification.createMany({ data: rows });

  async function list(query: Record<string, string> = {}) {
    const response = await request(httpServer)
      .get('/api/notifications')
      .query(query)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    return notificationListResponseSchema.parse(response.body);
  }

  async function unreadCount() {
    const response = await request(httpServer)
      .get('/api/notifications/unread-count')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    return notificationUnreadCountResponseSchema.parse(response.body).unreadCount;
  }

  function post(path: string, body: object = {}) {
    return request(httpServer)
      .post(`/api/notifications/${path}`)
      .set('Authorization', `Bearer ${token}`)
      .send(body);
  }

  async function readTarget(type: string, id: string, through: string) {
    const response = await post('read-target', { target: { type, id }, through }).expect(201);
    return markNotificationsReadResponseSchema.parse(response.body).updatedCount;
  }

  async function unreadIds(recipientUserId = 'user-a') {
    const rows = await prisma.userNotification.findMany({
      where: { recipientUserId, readAt: null },
      orderBy: { id: 'asc' },
      select: { id: true },
    });
    return rows.map(({ id }) => id);
  }

  const ids = ({ items }: NotificationListResponse) => items.map(({ id }) => id);
  const at = (second: number) => new Date(start.getTime() + second * 1_000).toISOString();

  /** Every page of one list from the first, two lines at a time; `between` runs after the first page. */
  async function walk(filter: 'ALL' | 'UNREAD', between?: () => Promise<unknown>) {
    const pages: string[][] = [];
    let cursor: string | null = null;
    do {
      const page: NotificationListResponse = await list({
        filter,
        limit: '2',
        ...(cursor ? { cursor } : {}),
      });
      pages.push(ids(page));
      cursor = page.pageInfo.nextCursor;
      if (pages.length === 1) await between?.();
    } while (cursor);
    return pages;
  }

  it('같은 문의와 같은 신고의 알림은 한 줄이고 조치 알림은 하나씩 남으며, 안 읽은 수는 안 읽은 줄의 수다', async () => {
    const readAt = new Date(start.getTime() + 30_000);
    await store([
      row(1, 'SUPPORT_TICKET_CREATED', 'ticket-1'),
      row(2, 'REPORT_RECEIVED', 'report-1', { readAt }),
      row(3, 'ENFORCEMENT_APPLIED', 'sanction.1'),
      row(4, 'SUPPORT_TICKET_REPLIED', 'ticket-2', { readAt }),
      row(5, 'SUPPORT_TICKET_REPLIED', 'ticket-1'),
      row(6, 'ENFORCEMENT_LIFTED', 'sanction.1'),
      row(7, 'SUPPORT_TICKET_REPLIED', 'ticket-1'),
      row(8, 'REPORT_RESOLVED', 'report-1', { readAt }),
      row(9, 'SUPPORT_TICKET_REPLIED', 'ticket-1', { recipientUserId: 'user-b' }),
    ]);

    const all = await list();
    expect(all.items.map((item) => [item.id, item.line.count, item.readAt !== null])).toEqual([
      ['n08', 1, true],
      ['n07', 2, false],
      ['n06', 1, false],
      ['n04', 1, true],
      ['n03', 1, false],
    ]);
    expect(ids(await list({ filter: 'UNREAD' }))).toEqual(['n07', 'n06', 'n03']);
    await expect(unreadCount()).resolves.toBe(3);
    await expect(prisma.userNotification.count()).resolves.toBe(9);
  });

  it('줄의 옛 알림 하나만 안 읽었어도 그 줄은 안 읽은 줄이다', async () => {
    await store([
      row(1, 'SUPPORT_TICKET_REPLIED', 'ticket-1'),
      row(2, 'SUPPORT_TICKET_REPLIED', 'ticket-1', { readAt: new Date(start.getTime() + 9_000) }),
    ]);

    const unread = await list({ filter: 'UNREAD' });
    expect(unread.items).toEqual([expect.objectContaining({ id: 'n02', readAt: null })]);
    await expect(unreadCount()).resolves.toBe(1);
  });

  it('안 읽은 줄의 수는 안 읽은 알림의 수이고, 가장 새 알림만 읽은 옛 줄도 같다', async () => {
    const readAt = new Date(start.getTime() + 30_000);
    await store([
      row(1, 'SUPPORT_TICKET_REPLIED', 'ticket-1'),
      row(2, 'SUPPORT_TICKET_REPLIED', 'ticket-1'),
      row(3, 'SUPPORT_TICKET_REPLIED', 'ticket-1', { readAt }),
      // Nothing of the newest kind is unread: the line still stands for its newest notification.
      row(4, 'REPORT_RECEIVED', 'report-1'),
      row(5, 'REPORT_RESOLVED', 'report-1', { readAt }),
    ]);

    expect((await list()).items.map((item) => [item.id, item.line.count, item.readAt])).toEqual([
      ['n05', 1, null],
      ['n03', 2, null],
    ]);
  });

  it.each(['ALL', 'UNREAD'] as const)(
    '%s 목록을 이어 읽는 사이 뒤쪽 줄에 새 알림이 와도 그 줄은 제자리에서 한 번 나온다',
    async (filter) => {
      await store([
        row(1, 'SUPPORT_TICKET_REPLIED', 'ticket-1'),
        row(2, 'REPORT_RECEIVED', 'report-1'),
        row(3, 'SUPPORT_TICKET_REPLIED', 'ticket-2'),
        row(4, 'ENFORCEMENT_APPLIED', 'sanction.1'),
        row(5, 'SUPPORT_TICKET_REPLIED', 'ticket-3'),
      ]);

      const pages = await walk(filter, async () => {
        const createdAt = await prisma.getDatabaseNow();
        await store([
          row(50, 'SUPPORT_TICKET_REPLIED', 'ticket-1', { createdAt }),
          row(51, 'REPORT_RESOLVED', 'report-9', { createdAt }),
        ]);
      });
      expect(pages).toEqual([['n05', 'n04'], ['n03', 'n02'], ['n01']]);
      expect(ids(await list({ filter })).slice(0, 2)).toEqual(['n51', 'n50']);
      await expect(unreadCount()).resolves.toBe((await walk('UNREAD')).flat().length);
    },
  );

  it('같은 때에 만든 줄도 쪽 사이에서 빠지거나 겹치지 않는다', async () => {
    const createdAt = start;
    await store(
      ['ticket-1', 'ticket-2', 'ticket-3', 'ticket-4', 'ticket-5'].flatMap((ticket, index) => [
        row(index * 2, 'SUPPORT_TICKET_CREATED', ticket, { createdAt }),
        row(index * 2 + 1, 'SUPPORT_TICKET_REPLIED', ticket, { createdAt }),
      ]),
    );
    await expect(walk('ALL')).resolves.toEqual([['n09', 'n07'], ['n05', 'n03'], ['n01']]);
  });

  it('줄을 읽으면 그 알림까지 모두 읽음이 되고, 뒤에 온 알림과 다른 줄은 안 읽음으로 남는다', async () => {
    await store([
      row(1, 'SUPPORT_TICKET_CREATED', 'ticket-1'),
      row(2, 'SUPPORT_TICKET_REPLIED', 'ticket-1'),
      row(3, 'SUPPORT_TICKET_REPLIED', 'ticket-1'),
      row(4, 'SUPPORT_TICKET_REPLIED', 'ticket-2'),
      row(5, 'ENFORCEMENT_APPLIED', 'sanction.1'),
      row(6, 'ENFORCEMENT_LIFTED', 'sanction.1'),
      row(7, 'SUPPORT_TICKET_REPLIED', 'ticket-1', { recipientUserId: 'user-b' }),
      // Came while the member was pressing the row of n03.
      row(8, 'SUPPORT_TICKET_REPLIED', 'ticket-1'),
    ]);

    await post('n03/read').expect(201);
    await expect(unreadIds()).resolves.toEqual(['n04', 'n05', 'n06', 'n08']);
    const line = (await list()).items.find((item) => item.target.id === 'ticket-1');
    expect(line).toMatchObject({ id: 'n08', readAt: null, line: { count: 1 } });

    // A measure's notifications are lines of their own.
    await post('n06/read').expect(201);
    await expect(unreadIds()).resolves.toEqual(['n04', 'n05', 'n08']);

    const response = await post('read', { notificationIds: ['n08', 'n04', 'n07'] }).expect(201);
    expect(markNotificationsReadResponseSchema.parse(response.body).updatedCount).toBe(2);
    await expect(unreadIds()).resolves.toEqual(['n05']);
    await expect(unreadIds('user-b')).resolves.toEqual(['n07']);
  });

  it('여러 번 온 소식은 읽은 뒤에도 같은 수로 남는다', async () => {
    await store([
      row(1, 'SUPPORT_TICKET_REPLIED', 'ticket-1', { readAt: new Date(start.getTime() + 1_500) }),
      row(2, 'SUPPORT_TICKET_REPLIED', 'ticket-1'),
      row(3, 'SUPPORT_TICKET_REPLIED', 'ticket-1'),
    ]);
    const counts = async () => (await list()).items.map((item) => item.line.count);

    await expect(counts()).resolves.toEqual([2]);
    await post('n03/read').expect(201);
    await expect(unreadCount()).resolves.toBe(0);
    await expect(counts()).resolves.toEqual([2]);
  });

  it('대상을 열어 본 때까지만 읽음이 되고, 다른 회원과 다른 종류의 대상은 바뀌지 않는다', async () => {
    await store([
      row(1, 'REPORT_RECEIVED', 'report-1'),
      row(2, 'REPORT_RESOLVED', 'report-1'),
      row(3, 'REPORT_RECEIVED', 'report-1', { recipientUserId: 'user-b' }),
      row(4, 'ENFORCEMENT_APPLIED', 'sanction.1'),
      row(5, 'ENFORCEMENT_LIFTED', 'sanction.1'),
    ]);

    await expect(readTarget('REPORT', 'report-1', at(1))).resolves.toBe(1);
    await expect(readTarget('REPORT', 'report-1', at(1))).resolves.toBe(0);
    await expect(readTarget('SUPPORT_TICKET', 'report-1', at(59))).resolves.toBe(0);
    await expect(unreadIds()).resolves.toEqual(['n02', 'n04', 'n05']);
    await expect(readTarget('ENFORCEMENT', 'sanction.1', at(59))).resolves.toBe(2);
    await expect(unreadIds()).resolves.toEqual(['n02']);
    await expect(unreadIds('user-b')).resolves.toEqual(['n03']);

    await post('read-target', { target: { type: 'REPORT', id: 'report-1' } }).expect(400);
  });

  describe('지우기', () => {
    async function hide(...notificationIds: string[]) {
      const response = await post('hide', { notificationIds }).expect(201);
      return hideNotificationsResponseSchema.parse(response.body).hiddenCount;
    }

    it('모인 줄은 그 알림까지 통째로 사라지고, 안 읽은 수에서도 빠지며, 행은 남는다', async () => {
      const readAt = new Date(start.getTime() + 30_000);
      await store([
        row(1, 'SUPPORT_TICKET_CREATED', 'ticket-1', { readAt }),
        row(2, 'SUPPORT_TICKET_REPLIED', 'ticket-1'),
        row(3, 'SUPPORT_TICKET_REPLIED', 'ticket-1'),
        row(4, 'ENFORCEMENT_APPLIED', 'sanction.1'),
        row(5, 'ENFORCEMENT_LIFTED', 'sanction.1', { readAt }),
        row(6, 'REPORT_RECEIVED', 'report-1'),
      ]);
      await expect(unreadCount()).resolves.toBe(3);

      // A measure's notifications are lines of their own.
      await expect(hide('n03', 'n05')).resolves.toBe(4);

      expect(ids(await list())).toEqual(['n06', 'n04']);
      expect(ids(await list({ filter: 'UNREAD' }))).toEqual(['n06', 'n04']);
      await expect(unreadCount()).resolves.toBe(2);
      await expect(prisma.userNotification.count()).resolves.toBe(6);
      // Hiding is not reading.
      await expect(unreadIds()).resolves.toEqual(['n02', 'n03', 'n04', 'n06']);
    });

    it('지운 줄에 새 소식이 오면 새 소식만으로 다시 나타난다', async () => {
      await store([
        row(1, 'SUPPORT_TICKET_REPLIED', 'ticket-1'),
        row(2, 'SUPPORT_TICKET_REPLIED', 'ticket-1'),
        row(3, 'REPORT_RESOLVED', 'report-1'),
      ]);
      await expect(hide('n02')).resolves.toBe(2);
      expect(ids(await list())).toEqual(['n03']);

      await store([row(4, 'SUPPORT_TICKET_REPLIED', 'ticket-1')]);

      expect((await list()).items.map((item) => [item.id, item.line.count])).toEqual([
        ['n04', 1],
        ['n03', 1],
      ]);
      await expect(unreadCount()).resolves.toBe(2);
    });

    it('누르는 사이에 온 알림은 남는다', async () => {
      await store([
        row(1, 'SUPPORT_TICKET_REPLIED', 'ticket-1'),
        row(2, 'SUPPORT_TICKET_REPLIED', 'ticket-1'),
      ]);

      await expect(hide('n01')).resolves.toBe(1);
      expect(ids(await list())).toEqual(['n02']);
    });

    it('이어 읽는 사이에 지워도 남은 줄은 빠지거나 겹치지 않는다', async () => {
      await store([
        row(1, 'SUPPORT_TICKET_REPLIED', 'ticket-1'),
        row(2, 'REPORT_RECEIVED', 'report-1'),
        row(3, 'SUPPORT_TICKET_REPLIED', 'ticket-2'),
        row(4, 'ENFORCEMENT_APPLIED', 'sanction.1'),
        row(5, 'SUPPORT_TICKET_REPLIED', 'ticket-3'),
      ]);

      await expect(walk('ALL', () => hide('n05', 'n03'))).resolves.toEqual([
        ['n05', 'n04'],
        ['n02', 'n01'],
      ]);
    });

    it('다른 회원의 알림과 없는 알림은 바꾸지 않는다', async () => {
      await store([
        row(1, 'SUPPORT_TICKET_REPLIED', 'ticket-1'),
        row(2, 'SUPPORT_TICKET_REPLIED', 'ticket-1', { recipientUserId: 'user-b' }),
      ]);

      await expect(hide('n02', 'none')).resolves.toBe(0);
      await expect(hide('n01')).resolves.toBe(1);
      await expect(
        prisma.userNotification.findMany({ where: { hiddenAt: null }, select: { id: true } }),
      ).resolves.toEqual([{ id: 'n02' }]);
      await post('hide', { notificationIds: [] }).expect(400);
    });
  });

  it('문의와 신고의 상세가 보여 주는 때로 그 알림이 읽음이 된다', async () => {
    const send = (path: string, body: object) =>
      request(httpServer).post(path).set('Authorization', `Bearer ${token}`).send(body).expect(201);
    const get = (path: string) =>
      request(httpServer).get(path).set('Authorization', `Bearer ${token}`).expect(200);

    const created = await send('/api/support/tickets', {
      category: 'BUG',
      subject: '바로 열어 볼 문의',
      body: '문의 본문',
    });
    const ticketId = (created.body as { ticket: { id: string } }).ticket.id;
    const now = await prisma.getDatabaseNow();
    await prisma.$transaction(async (tx) => {
      const answer = await replyToSupportTicket(tx, {
        ticketId,
        actor: { type: 'OPERATOR', auditEventId: 'audit-notification-lines' },
        body: '운영팀 답변',
        status: 'WAITING_USER',
        now,
      });
      await notificationWriter.appendNotification(tx, {
        kind: 'SUPPORT_TICKET_REPLIED',
        recipientUserId: answer.requesterUserId,
        sender: { type: 'OPERATOR' },
        sourceEventKey: notificationSourceEventKeys.supportTicketReplied(answer.messageId),
        targetId: ticketId,
        payload: { status: 'WAITING_USER', occurredAt: now.toISOString() },
        occurredAt: now,
      });
    });
    const ticket = await get(`/api/support/tickets/${ticketId}`);
    const { updatedAt } = (ticket.body as { ticket: { updatedAt: string } }).ticket;
    await expect(readTarget('SUPPORT_TICKET', ticketId, updatedAt)).resolves.toBe(2);

    const sent = await send('/api/reports', {
      targetType: 'PROFILE',
      targetId: 'user-b',
      reason: 'OTHER',
      detail: '신고 상세',
      falseReportDisclaimerAccepted: true,
    });
    const reportId = (sent.body as { report: { id: string } }).report.id;
    const report = await get(`/api/reports/${reportId}`);
    const { receivedAt } = (report.body as { report: { receivedAt: string } }).report;
    await expect(readTarget('REPORT', reportId, receivedAt)).resolves.toBe(1);
    await expect(unreadCount()).resolves.toBe(0);

    // The inbox names the report as the member's own report list does.
    const reports = await get('/api/reports');
    const [listed] = reportListResponseSchema.parse(reports.body).items;
    const line = (await list()).items.find((item) => item.target.id === reportId)?.line;
    expect(line?.report).toEqual({
      targetType: listed?.targetType,
      targetNickname: listed?.targetNickname,
      targetWithdrawn: false,
    });

    // The same report under another member's notification says nothing of it.
    await store([row(1, 'REPORT_RECEIVED', reportId, { recipientUserId: 'user-b' })]);
    token = (await authSessionService.issueAuthResult('user-b', 'user-b@kangwon.ac.kr', false))
      .accessToken;
    expect((await list()).items.map((item) => item.line.report)).toEqual([null]);
  });
});
