import type { PrismaClient } from '@repo/database/client';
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

const ADDRESS = 'restricted@kangwon.ac.kr';

/**
 * The mail copy of a suspension or a permanent ban (notification-inbox.md NI-R17). It says which it is and until
 * when, and leads to the login, after which the member sees the reason. The dispatcher sends it to an account that is
 * already restricted, and reads the measure right before.
 */
describe('Enforcement notice mail integration', () => {
  const suite = useIntegrationTestSuite('enforcement_notice_mail');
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

  /** The account state and the notice, as the decision writes them in one transaction. */
  async function impose(
    enforcement: 'SUSPENSION' | 'PERMANENT_BAN' | 'WARNING',
    account: { status: 'ACTIVE' | 'SUSPENDED' | 'BANNED'; suspendedUntil?: Date },
  ) {
    // The dispatcher compares it with the database's clock, which may run a little behind this process's.
    const occurredAt = await suite.prisma.getDatabaseNow();
    const targetId = 'sanction.sanction-1';
    await admin.$transaction(async (tx) => {
      await tx.userAccount.update({ where: { id: 'user-a' }, data: account });
      await tx.sanction.create({
        data: {
          id: 'sanction-1',
          targetUserId: 'user-a',
          kind: enforcement,
          severity: enforcement === 'WARNING' ? 'MINOR' : 'CRITICAL',
          reason: 'THREAT',
          startsAt: occurredAt,
          endsAt: account.suspendedUntil ?? null,
          createdAt: occurredAt,
          operatorAuditEventId: 'audit-sanction',
        },
      });
      await suite.app
        .get<NotificationWriterPort>(NOTIFICATION_WRITER, { strict: false })
        .appendNotification(tx, {
          kind: 'ENFORCEMENT_APPLIED',
          recipientUserId: 'user-a',
          sender: { type: 'OPERATOR' },
          sourceEventKey: notificationSourceEventKeys.enforcementApplied(targetId),
          targetId,
          payload: { enforcement, reason: 'THREAT', occurredAt: occurredAt.toISOString() },
          occurredAt,
        });
    });
  }

  const until = new Date('2099-03-04T00:00:00.000Z');

  it.each([
    [
      '기한이 있는 정지',
      'SUSPENSION',
      { status: 'SUSPENDED', suspendedUntil: until },
      ['계정 이용이 정지되었습니다', '2099년 3월 4일 오전 9:00까지 이용이 정지됩니다.'],
    ],
    [
      '끝이 없는 정지',
      'SUSPENSION',
      { status: 'SUSPENDED' },
      ['계정 이용이 정지되었습니다', '정지 해제 시점은 운영팀 검토 후 안내해 드립니다.'],
    ],
    ['영구정지', 'PERMANENT_BAN', { status: 'BANNED' }, ['계정이 영구 이용 정지되었습니다']],
  ] as const)(
    '%s를 받은 회원의 주소로 종류와 끝나는 때를 한 번 보내고, 이유와 조치 id는 싣지 않는다',
    async (_name, enforcement, account, told) => {
      await impose(enforcement, account);

      await expect(dispatcher().dispatchOnce()).resolves.toMatchObject({ claimed: 1, accepted: 1 });
      await expect(dispatcher().dispatchOnce()).resolves.toMatchObject({ claimed: 0 });

      expect(sent).toHaveLength(1);
      expect(sent[0]!.toEmail).toBe(ADDRESS);
      const mail = JSON.stringify(sent[0]!.mail);
      for (const words of [...told, 'https://dormduri.com/login?next=%2Frestricted']) {
        expect(mail).toContain(words);
      }
      for (const hidden of ['THREAT', '협박', 'sanction-1', 'audit-sanction']) {
        expect(mail).not.toContain(hidden);
      }
      expect(await admin.notificationMailOutboxEvent.count()).toBe(0);
    },
  );

  it.each([
    [
      '취소된',
      {
        revokedAt: new Date(),
        revokeReason: '잘못된 조치',
        revokeAuditEventId: 'audit-revoke',
      },
    ],
    [
      '끝난',
      {
        startsAt: new Date('2020-03-01T00:00:00.000Z'),
        endsAt: new Date('2020-03-08T00:00:00.000Z'),
      },
    ],
  ])('보내기 전에 %s 조치는 보내지 않고 대기 행을 지운다', async (_name, change) => {
    await impose('SUSPENSION', { status: 'SUSPENDED', suspendedUntil: until });
    await admin.sanction.update({ where: { id: 'sanction-1' }, data: change });

    await expect(dispatcher().dispatchOnce()).resolves.toMatchObject({ claimed: 1, skipped: 1 });

    expect(sent).toEqual([]);
    expect(await admin.notificationMailOutboxEvent.count()).toBe(0);
  });

  describe('계정이 다시 열린 메일', () => {
    /** The notice a revocation leaves, for an account in the state it has when the mail goes out. */
    async function lift(accountReopened: boolean, account: { status: 'ACTIVE' | 'SUSPENDED' }) {
      const occurredAt = await suite.prisma.getDatabaseNow();
      const targetId = 'sanction.sanction-1';
      await admin.$transaction(async (tx) => {
        await tx.userAccount.update({ where: { id: 'user-a' }, data: account });
        await suite.app
          .get<NotificationWriterPort>(NOTIFICATION_WRITER, { strict: false })
          .appendNotification(tx, {
            kind: 'ENFORCEMENT_LIFTED',
            recipientUserId: 'user-a',
            sender: { type: 'OPERATOR' },
            sourceEventKey: notificationSourceEventKeys.enforcementLifted(targetId),
            targetId,
            payload: {
              enforcement: 'SUSPENSION',
              accountReopened,
              occurredAt: occurredAt.toISOString(),
            },
            occurredAt,
          });
      });
    }

    it('다시 이용할 수 있게 된 회원에게 한 번 보내고 조치 종류는 싣지 않는다', async () => {
      await lift(true, { status: 'ACTIVE' });

      await expect(dispatcher().dispatchOnce()).resolves.toMatchObject({ claimed: 1, accepted: 1 });

      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({
        toEmail: ADDRESS,
        mail: { subject: '[돔두리] 계정을 다시 이용할 수 있습니다' },
      });
      expect(JSON.stringify(sent[0]!.mail)).not.toContain('정지');
    });

    it('보내기 전에 다시 제한됐으면 보내지 않고 대기 행을 지운다', async () => {
      await lift(true, { status: 'SUSPENDED' });

      await expect(dispatcher().dispatchOnce()).resolves.toMatchObject({ claimed: 1, skipped: 1 });

      expect(sent).toEqual([]);
      expect(await admin.notificationMailOutboxEvent.count()).toBe(0);
    });

    it('계정이 그대로면 알림함에만 남는다', async () => {
      await lift(false, { status: 'ACTIVE' });

      await expect(dispatcher().dispatchOnce()).resolves.toMatchObject({ claimed: 0 });

      expect(await admin.userNotification.count()).toBe(1);
    });
  });

  it('경고는 알림함에만 남고 메일이 없다', async () => {
    await impose('WARNING', { status: 'ACTIVE' });

    await expect(dispatcher().dispatchOnce()).resolves.toMatchObject({ claimed: 0 });

    expect(sent).toEqual([]);
    expect(await admin.userNotification.count()).toBe(1);
  });
});
