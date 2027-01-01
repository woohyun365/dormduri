import type { Prisma, PrismaClient } from '@repo/database/client';
import { notificationSourceEventKeys } from '@repo/notifications-data-access';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  NOTIFICATION_WRITER,
  type NotificationWriterPort,
} from '#engagement/notifications/application/ports/notification-writer.port.js';
import { NotificationMailDispatcherService } from '#engagement/notifications/mail/notification-mail-dispatcher.service.js';
import {
  NOTIFICATION_MAIL_SENDER,
  type NotificationMailMessage,
  type NotificationMailSender,
} from '#engagement/notifications/mail/notification-mail-sender.js';
import { createIntegrationAdminPrisma } from '#api-test/integration/_support/integration-db.js';
import { seedRegisteredAssignedParticipant } from '#api-test/integration/_support/fixtures/participants.fixture.js';
import { seedBaseSeasonFixtures } from '#api-test/integration/_support/fixtures/reference-data.fixture.js';
import { useIntegrationTestSuite } from '#api-test/integration/_support/integration-suite.js';

const TICKET_ID = 'ticket-a';
const ADDRESS = 'user-a@kangwon.ac.kr';

/**
 * Of a ticket only the decision on an appeal against a suspension or a permanent ban goes by mail (support-communication.md
 * SC-R5, notification-inbox.md NI-R17). The writer of the backoffice and of the user API is the same library call; the
 * dispatcher reads what the appeal is about and the member's address when it sends.
 */
describe('Support mail integration', () => {
  const suite = useIntegrationTestSuite('support_reply_mail');
  let admin: PrismaClient;
  let sent: NotificationMailMessage[];

  beforeAll(() => {
    admin = createIntegrationAdminPrisma(suite.databaseSandbox);
  });

  afterAll(async () => {
    await admin?.$disconnect();
  });

  beforeEach(async () => {
    vi.restoreAllMocks();
    sent = [];
    vi.spyOn(
      suite.app.get<NotificationMailSender>(NOTIFICATION_MAIL_SENDER),
      'send',
    ).mockImplementation((message) => {
      sent.push(message);
      return Promise.resolve({ providerMessageId: 'provider-1' });
    });
    await seedBaseSeasonFixtures(suite.prisma);
    await seedRegisteredAssignedParticipant(suite.prisma, {
      userId: 'user-a',
      participantId: 'participant-a',
      email: ADDRESS,
      nickname: '유저가',
    });
  });

  const dispatcher = () => suite.app.get(NotificationMailDispatcherService);
  const mailRows = () => admin.notificationMailOutboxEvent.findMany();

  async function appendReply(
    tx: Prisma.TransactionClient,
    answered: 'SUPPORT_TICKET_REPLIED' | 'SUPPORT_TICKET_RESOLVED',
  ) {
    // The dispatcher compares it with the database's clock, which may run a little behind this process's.
    const occurredAt = await suite.prisma.getDatabaseNow();
    const notice = {
      recipientUserId: 'user-a',
      sender: { type: 'OPERATOR' },
      targetId: TICKET_ID,
      occurredAt,
    } as const;
    const writer = suite.app.get<NotificationWriterPort>(NOTIFICATION_WRITER, { strict: false });
    return answered === 'SUPPORT_TICKET_REPLIED'
      ? writer.appendNotification(tx, {
          ...notice,
          kind: answered,
          sourceEventKey: notificationSourceEventKeys.supportTicketReplied('message-1'),
          payload: { status: 'WAITING_USER', occurredAt: occurredAt.toISOString() },
        })
      : writer.appendNotification(tx, {
          ...notice,
          kind: answered,
          sourceEventKey: notificationSourceEventKeys.supportTicketStatusChanged({
            ticketId: TICKET_ID,
            status: 'RESOLVED',
            changedAt: occurredAt,
          }),
          payload: { status: 'RESOLVED', occurredAt: occurredAt.toISOString() },
        });
  }

  /** The member's decided appeal against a measure of the given kind, without the notice the decision leaves. */
  async function seedDecidedAppeal(
    kind: 'HIDDEN_TEXT' | 'WARNING' | 'SUSPENSION' | 'PERMANENT_BAN',
    consent = false,
  ) {
    const occurredAt = await suite.prisma.getDatabaseNow();
    const record = {
      id: 'measure-1',
      targetUserId: 'user-a',
      reason: 'THREAT',
      createdAt: occurredAt,
      operatorAuditEventId: 'audit-measure',
    } as const;
    const hiddenText = kind === 'HIDDEN_TEXT';
    if (hiddenText) {
      await admin.contentMeasure.create({
        data: {
          ...record,
          targetType: 'SEASON_PROFILE_INTRO',
          targetId: 'participant-a',
          hiddenAt: occurredAt,
          deletionDueAt: new Date(occurredAt.getTime() + 60_000),
        },
      });
    } else {
      await admin.sanction.create({
        data: {
          ...record,
          kind,
          severity: kind === 'WARNING' ? 'MINOR' : 'CRITICAL',
          startsAt: occurredAt,
        },
      });
    }
    await admin.supportTicket.create({
      data: {
        id: TICKET_ID,
        requesterUserId: 'user-a',
        category: 'APPEAL',
        appealCategory: hiddenText ? 'TEMPORARY_RESTRICTION' : 'SANCTION',
        relatedEntityId: `${hiddenText ? 'content-measure' : 'sanction'}.${record.id}`,
        subject: '비밀 제목',
        status: 'CLOSED',
        closedAt: occurredAt,
        appealOutcome: 'UPHELD',
        appealDecidedAt: occurredAt,
        appealAuditEventId: 'audit-appeal',
        emailReplyConsent: consent,
      },
    });
  }

  async function appendDecision(tx: Prisma.TransactionClient) {
    const occurredAt = await suite.prisma.getDatabaseNow();
    return suite.app
      .get<NotificationWriterPort>(NOTIFICATION_WRITER, { strict: false })
      .appendNotification(tx, {
        kind: 'SUPPORT_APPEAL_RESOLVED',
        recipientUserId: 'user-a',
        sender: { type: 'OPERATOR' },
        sourceEventKey: notificationSourceEventKeys.supportAppealDecided(TICKET_ID),
        targetId: TICKET_ID,
        payload: { outcome: 'UPHELD', occurredAt: occurredAt.toISOString() },
        occurredAt,
      });
  }

  const tellDecision = () => suite.prisma.$transaction((tx) => appendDecision(tx));

  async function decide(...appeal: Parameters<typeof seedDecidedAppeal>) {
    await seedDecidedAppeal(...appeal);
    await tellDecision();
  }

  describe('답변과 해결', () => {
    // A ticket of before this rule can still hold the member's old choice of a mail.
    beforeEach(async () => {
      await admin.supportTicket.create({
        data: {
          id: TICKET_ID,
          requesterUserId: 'user-a',
          category: 'ACCOUNT',
          subject: '비밀 제목',
          status: 'WAITING_USER',
          emailReplyConsent: true,
        },
      });
    });

    it('전에 메일을 켠 문의여도 알림만 남기고 메일 대기 행을 쓰지 않는다', async () => {
      await suite.prisma.$transaction((tx) => appendReply(tx, 'SUPPORT_TICKET_REPLIED'));
      await suite.prisma.$transaction((tx) => appendReply(tx, 'SUPPORT_TICKET_RESOLVED'));

      expect(await mailRows()).toEqual([]);
      await expect(dispatcher().dispatchOnce()).resolves.toMatchObject({ claimed: 0 });
      expect(sent).toEqual([]);
      expect(await admin.userNotification.count()).toBe(2);
    });

    it('앞 판이 쌓아 둔 메일 대기 행은 보내지 않고 지운다', async () => {
      const { notificationId } = await suite.prisma.$transaction((tx) =>
        appendReply(tx, 'SUPPORT_TICKET_REPLIED'),
      );
      const now = await suite.prisma.getDatabaseNow();
      await admin.notificationMailOutboxEvent.create({
        data: { notificationId, availableAt: now, createdAt: now },
      });

      await expect(dispatcher().dispatchOnce()).resolves.toMatchObject({ claimed: 1, skipped: 1 });

      expect(sent).toEqual([]);
      expect(await mailRows()).toEqual([]);
      expect(await admin.userNotification.count()).toBe(1);
    });
  });

  describe('이의 결과', () => {
    it.each([
      ['SUSPENSION', { status: 'SUSPENDED' }],
      ['PERMANENT_BAN', { status: 'BANNED' }],
    ] as const)('%s에 대한 이의면 지금 주소로 한 번만 보낸다', async (kind, account) => {
      await decide(kind);
      // The same event again (a retried command) adds neither a notification nor a mail.
      await expect(tellDecision()).resolves.toMatchObject({ created: false });
      expect(await mailRows()).toHaveLength(1);
      await admin.userAccount.update({ where: { id: 'user-a' }, data: account });

      await expect(dispatcher().dispatchOnce()).resolves.toMatchObject({ claimed: 1, accepted: 1 });
      await expect(dispatcher().dispatchOnce()).resolves.toMatchObject({ claimed: 0 });

      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({
        toEmail: ADDRESS,
        kind: 'SUPPORT_APPEAL_RESOLVED',
        mail: { subject: '[돔두리] 이의 신청 결과를 안내해 드립니다' },
      });
      const mail = JSON.stringify(sent[0]!.mail);
      expect(mail).toContain(`/support/inquiries/${TICKET_ID}`);
      for (const hidden of ['비밀 제목', '유지', 'THREAT', '정지']) {
        expect(mail).not.toContain(hidden);
      }
      expect(await mailRows()).toEqual([]);
      expect(await admin.userNotification.count()).toBe(1);
    });

    it.each([
      ['WARNING', false],
      ['WARNING', true],
      ['HIDDEN_TEXT', false],
      ['HIDDEN_TEXT', true],
    ] as const)(
      '그 밖의 조치에 대한 이의는 전에 메일을 켠 문의여도 보내지 않는다(%s, 켬 %s)',
      async (kind, consent) => {
        await decide(kind, consent);
        await expect(dispatcher().dispatchOnce()).resolves.toMatchObject({ skipped: 1 });
        expect(sent).toEqual([]);
      },
    );

    it.each([
      ['탈퇴한 계정', { deletedAt: new Date() }],
      ['합성 계정', { kind: 'SYNTHETIC_OWNER_CHECK' as const }],
    ])('%s에는 보내지 않고 행을 지운다', async (_name, data) => {
      await decide('SUSPENSION');
      await admin.userAccount.update({ where: { id: 'user-a' }, data });

      await expect(dispatcher().dispatchOnce()).resolves.toMatchObject({ skipped: 1 });
      expect(sent).toEqual([]);
      expect(await mailRows()).toEqual([]);
    });
  });

  it('되돌린 transaction은 알림도 메일 대기 행도 남기지 않는다', async () => {
    await seedDecidedAppeal('SUSPENSION');
    await expect(
      suite.prisma.$transaction(async (tx) => {
        await appendDecision(tx);
        throw new Error('rolled back');
      }),
    ).rejects.toThrow('rolled back');

    expect(await mailRows()).toEqual([]);
    expect(await admin.userNotification.count()).toBe(0);
  });

  it('실패한 메일은 다시 시도할 때 계정을 새로 읽는다', async () => {
    await decide('SUSPENSION');
    const now = await suite.prisma.getDatabaseNow();
    vi.spyOn(
      suite.app.get<NotificationMailSender>(NOTIFICATION_MAIL_SENDER),
      'send',
    ).mockRejectedValueOnce(new Error('provider down'));

    await expect(dispatcher().dispatchOnce(now)).resolves.toMatchObject({ failed: 1 });
    // The retry waits: the same moment claims nothing.
    await expect(dispatcher().dispatchOnce(now)).resolves.toMatchObject({ claimed: 0 });
    expect(await mailRows()).toMatchObject([{ sendAttempts: 1, lockedAt: null }]);

    await admin.userAccount.update({ where: { id: 'user-a' }, data: { deletedAt: now } });
    await expect(
      dispatcher().dispatchOnce(new Date(now.getTime() + 60_000)),
    ).resolves.toMatchObject({ skipped: 1 });
    expect(await mailRows()).toEqual([]);
  });

  it('잡은 행은 lease가 지나기 전에는 다시 잡히지 않고, 지나면 다시 잡힌다', async () => {
    await decide('SUSPENSION');
    const now = await suite.prisma.getDatabaseNow();
    await admin.notificationMailOutboxEvent.updateMany({
      data: { lockedAt: now, lockedBy: 'stopped-process', sendAttempts: 1 },
    });

    await expect(dispatcher().dispatchOnce(now)).resolves.toMatchObject({ claimed: 0 });
    await expect(
      dispatcher().dispatchOnce(new Date(now.getTime() + 30_000)),
    ).resolves.toMatchObject({ accepted: 1 });
  });

  it('알림이 지워지면 메일 대기 행도 함께 지워진다', async () => {
    await decide('SUSPENSION');
    expect(await mailRows()).toHaveLength(1);
    await admin.userNotification.deleteMany();

    expect(await mailRows()).toEqual([]);
  });
});
