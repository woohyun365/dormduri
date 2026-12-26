import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Prisma, PrismaClient } from '@repo/database/client';
import type { SupportTicketCategory, SupportTicketStatus } from '@repo/database/enums';
import { AuthSessionService } from '#user/auth/sessions/auth-session.service.js';
import { RetentionWorkerPrismaService } from '#platform/database/prisma.service.js';
import { runRetentionDisposalTask } from '#compliance/retention/application/retention-disposal-runner.js';
import {
  CloseIdleSupportTicketsCommand,
  SUPPORT_TICKET_AUTO_CLOSE_BATCH_SIZE,
} from '#engagement/support/commands/close-idle-support-tickets.command.js';
import { SUPPORT_TICKET_DISPOSAL_TASKS } from '#engagement/support/retention/support-ticket-disposal.tasks.js';
import { createIntegrationAdminPrisma } from '#api-test/integration/_support/integration-db.js';
import { seedBaseSeasonFixtures } from '#api-test/integration/_support/fixtures/reference-data.fixture.js';
import { seedRegisteredAssignedParticipant } from '#api-test/integration/_support/fixtures/participants.fixture.js';
import { useIntegrationTestSuite } from '#api-test/integration/_support/integration-suite.js';

const DAY_MS = 24 * 60 * 60_000;
const NOW = new Date('2030-06-01T00:00:00.000Z');
const daysBefore = (days: number, laterMs = 0) => new Date(NOW.getTime() - days * DAY_MS + laterMs);

/** Closing tickets the member left and deleting closed ones (support-communication.md SC-R2, data-retention.md #8). */
describe('Support ticket lifecycle integration', () => {
  const suite = useIntegrationTestSuite('support_ticket_lifecycle');
  let admin: PrismaClient;

  beforeAll(() => {
    admin = createIntegrationAdminPrisma(suite.databaseSandbox);
  });

  afterAll(async () => {
    await admin?.$disconnect();
  });

  beforeEach(async () => {
    await seedBaseSeasonFixtures(suite.prisma);
    await seedRegisteredAssignedParticipant(suite.prisma, {
      userId: 'user-a',
      participantId: 'participant-a',
      email: 'user-a@kangwon.ac.kr',
      nickname: '유저가',
    });
  });

  function ticket(
    id: string,
    status: SupportTicketStatus,
    data: Partial<Prisma.SupportTicketCreateManyInput> = {},
  ): Prisma.SupportTicketCreateManyInput {
    const createdAt = data.createdAt ?? daysBefore(20);
    return {
      id,
      requesterUserId: 'user-a',
      category: 'BUG',
      subject: '문의',
      status,
      statusChangedAt: createdAt,
      lastMessageAt: createdAt,
      createdAt,
      ...data,
    };
  }

  async function seed(...tickets: Prisma.SupportTicketCreateManyInput[]) {
    await admin.supportTicket.createMany({ data: tickets });
    await admin.supportTicketMessage.createMany({
      data: tickets.map((row) => ({
        ticketId: row.id!,
        senderType: 'USER' as const,
        senderUserId: 'user-a',
        body: '문의 본문',
        createdAt: row.createdAt!,
      })),
    });
  }

  describe('회원 글이 14일 없는 문의 닫기', () => {
    const closeIdle = (now = NOW) => suite.app.get(CloseIdleSupportTicketsCommand).execute(now);

    it('회원을 기다리는 이의는 14일이 지나도 닫지 않고 해결된 이의는 닫는다', async () => {
      const appeal = { category: 'APPEAL', appealCategory: 'SANCTION' } as const;
      const longAgo = daysBefore(60);
      await seed(
        ticket('appeal-waiting', 'WAITING_USER', { ...appeal, statusChangedAt: longAgo }),
        ticket('appeal-resolved', 'RESOLVED', {
          ...appeal,
          statusChangedAt: longAgo,
          closedAt: longAgo,
        }),
        ticket('bug-waiting', 'WAITING_USER', { statusChangedAt: longAgo }),
      );

      await expect(closeIdle()).resolves.toEqual({ closedCount: 2 });
      expect(
        await admin.supportTicket.findMany({
          orderBy: { id: 'asc' },
          select: { id: true, status: true },
        }),
      ).toEqual([
        { id: 'appeal-resolved', status: 'CLOSED' },
        { id: 'appeal-waiting', status: 'WAITING_USER' },
        { id: 'bug-waiting', status: 'CLOSED' },
      ]);
    });

    it('회원을 기다린 지 14일이 된 문의와 해결된 문의만 닫고 알림을 남기지 않는다', async () => {
      const resolvedAt = daysBefore(14);
      await seed(
        ticket('waiting-14d', 'WAITING_USER', { statusChangedAt: daysBefore(14) }),
        ticket('waiting-almost', 'WAITING_USER', { statusChangedAt: daysBefore(14, 1) }),
        ticket('resolved-14d', 'RESOLVED', { statusChangedAt: resolvedAt, closedAt: resolvedAt }),
        ticket('resolved-almost', 'RESOLVED', {
          statusChangedAt: daysBefore(14, 1),
          closedAt: daysBefore(14, 1),
        }),
        ticket('open', 'OPEN'),
        ticket('waiting-operator', 'WAITING_OPERATOR'),
        ticket('closed', 'CLOSED', { closedAt: daysBefore(20) }),
      );

      await expect(closeIdle()).resolves.toEqual({ closedCount: 2 });

      const rows = await admin.supportTicket.findMany({
        orderBy: { id: 'asc' },
        select: { id: true, status: true, closedAt: true, statusChangedAt: true },
      });
      expect(rows).toEqual([
        {
          id: 'closed',
          status: 'CLOSED',
          closedAt: daysBefore(20),
          statusChangedAt: daysBefore(20),
        },
        { id: 'open', status: 'OPEN', closedAt: null, statusChangedAt: daysBefore(20) },
        // Already over when it was resolved: the retention period keeps counting from there.
        { id: 'resolved-14d', status: 'CLOSED', closedAt: resolvedAt, statusChangedAt: NOW },
        {
          id: 'resolved-almost',
          status: 'RESOLVED',
          closedAt: daysBefore(14, 1),
          statusChangedAt: daysBefore(14, 1),
        },
        { id: 'waiting-14d', status: 'CLOSED', closedAt: NOW, statusChangedAt: NOW },
        {
          id: 'waiting-almost',
          status: 'WAITING_USER',
          closedAt: null,
          statusChangedAt: daysBefore(14, 1),
        },
        {
          id: 'waiting-operator',
          status: 'WAITING_OPERATOR',
          closedAt: null,
          statusChangedAt: daysBefore(20),
        },
      ]);
      expect(await admin.userNotification.count()).toBe(0);
      expect(await admin.notificationOutboxEvent.count()).toBe(0);
      await expect(closeIdle()).resolves.toEqual({ closedCount: 0 });
    });

    it('한 번에 정한 수만 오래 기다린 순서로 닫고 나머지는 다음 실행이 닫는다', async () => {
      await seed(
        ...Array.from({ length: SUPPORT_TICKET_AUTO_CLOSE_BATCH_SIZE }, (_, index) =>
          ticket(`waiting-${index}`, 'WAITING_USER', { statusChangedAt: daysBefore(16) }),
        ),
        ticket('waiting-shortest', 'WAITING_USER', { statusChangedAt: daysBefore(15) }),
      );

      await expect(closeIdle()).resolves.toEqual({
        closedCount: SUPPORT_TICKET_AUTO_CLOSE_BATCH_SIZE,
      });
      expect(
        await admin.supportTicket.findMany({
          where: { status: 'WAITING_USER' },
          select: { id: true },
        }),
      ).toEqual([{ id: 'waiting-shortest' }]);
      await expect(closeIdle()).resolves.toEqual({ closedCount: 1 });
    });

    it('다른 쓰기가 잡은 문의는 기다리지 않고 남기며, 그 쓰기가 회원 글이면 다음 실행도 닫지 않는다', async () => {
      await seed(
        ticket('held', 'WAITING_USER', { statusChangedAt: daysBefore(15) }),
        ticket('free', 'WAITING_USER', { statusChangedAt: daysBefore(15) }),
      );

      await admin.$transaction(async (tx) => {
        await tx.supportTicket.update({
          where: { id: 'held' },
          data: { status: 'WAITING_OPERATOR', statusChangedAt: NOW, lastMessageAt: NOW },
        });
        await expect(closeIdle()).resolves.toEqual({ closedCount: 1 });
      });

      await expect(closeIdle()).resolves.toEqual({ closedCount: 0 });
      const held = await admin.supportTicket.findUniqueOrThrow({ where: { id: 'held' } });
      expect(held).toMatchObject({ status: 'WAITING_OPERATOR', closedAt: null });
    });

    it('회원의 이어 쓰기와 겹치면 열린 채 글이 남거나, 닫히고 글이 거절된다', async () => {
      const token = (
        await suite.app
          .get(AuthSessionService)
          .issueAuthResult('user-a', 'user-a@kangwon.ac.kr', false)
      ).accessToken;
      const server = suite.app.getHttpServer() as Parameters<typeof request>[0];
      const databaseNow = await suite.prisma.getDatabaseNow();
      const ids = Array.from({ length: 6 }, (_, index) => `race-${index}`);
      const longAgo = new Date(databaseNow.getTime() - 15 * DAY_MS);
      await seed(...ids.map((id) => ticket(id, 'WAITING_USER', { createdAt: longAgo })));

      const [, ...appended] = await Promise.all([
        closeIdle(databaseNow),
        ...ids.map((id) =>
          request(server)
            .post(`/api/support/tickets/${id}/messages`)
            .set('Authorization', `Bearer ${token}`)
            .send({ body: '이어 쓰는 글' }),
        ),
      ]);

      for (const [index, id] of ids.entries()) {
        const row = await admin.supportTicket.findUniqueOrThrow({
          where: { id },
          select: { status: true, closedAt: true, _count: { select: { messages: true } } },
        });
        const response = appended[index]!;
        if (response.status === 201) {
          expect(row).toEqual({
            status: 'WAITING_OPERATOR',
            closedAt: null,
            _count: { messages: 2 },
          });
        } else {
          expect([response.status, (response.body as { code: string }).code]).toEqual([
            409,
            'SUPPORT_TICKET_CLOSED',
          ]);
          expect(row).toEqual({ status: 'CLOSED', closedAt: databaseNow, _count: { messages: 1 } });
        }
      }
    });
  });

  describe('닫힌 문의 파기', () => {
    function task(name: string) {
      const found = SUPPORT_TICKET_DISPOSAL_TASKS.find((candidate) => candidate.name === name);
      if (!found) throw new Error(`${name} disposal task required`);
      return found;
    }

    const dispose = (name: string) =>
      runRetentionDisposalTask(suite.app.get(RetentionWorkerPrismaService), task(name), {
        now: NOW,
        runDeadlineMs: Date.now() + 60_000,
      });

    const closed = (id: string, category: SupportTicketCategory, closedAt: Date) =>
      ticket(id, 'CLOSED', {
        category,
        closedAt,
        createdAt: new Date(closedAt.getTime() - DAY_MS),
      });

    it('일반 문의는 종결 1년, 신고·차단·이의 신청 문의는 3년에 메시지까지 지운다', async () => {
      const old = daysBefore(5 * 365);
      await seed(
        closed('bug-1y', 'BUG', daysBefore(365)),
        closed('bug-almost', 'BUG', daysBefore(365, 1)),
        closed('privacy-1y', 'PRIVACY_REQUEST', daysBefore(365)),
        closed('report-1y', 'REPORT_OR_BLOCK', daysBefore(365)),
        closed('report-3y', 'REPORT_OR_BLOCK', daysBefore(3 * 365)),
        closed('appeal-3y', 'APPEAL', daysBefore(3 * 365)),
        closed('appeal-almost', 'APPEAL', daysBefore(3 * 365, 1)),
        // Not closed, however old: an open appeal keeps its identity (DR-R7).
        ticket('appeal-open', 'OPEN', { category: 'APPEAL', createdAt: old }),
        ticket('bug-resolved', 'RESOLVED', { createdAt: old, closedAt: old }),
      );

      await expect(dispose('support-ticket')).resolves.toMatchObject({ disposedCount: 2 });
      await expect(dispose('support-incident-ticket')).resolves.toMatchObject({ disposedCount: 2 });

      const left = ['appeal-almost', 'appeal-open', 'bug-almost', 'bug-resolved', 'report-1y'];
      const tickets = await admin.supportTicket.findMany({
        select: { id: true },
        orderBy: { id: 'asc' },
      });
      expect(tickets.map(({ id }) => id)).toEqual(left);
      const messages = await admin.supportTicketMessage.findMany({ select: { ticketId: true } });
      expect(messages.map(({ ticketId }) => ticketId).sort()).toEqual(left);
      const records = await admin.dataDisposalRecord.findMany({
        select: { task: true, deletedCount: true, oldestBasisAt: true },
        orderBy: { task: 'asc' },
      });
      expect(records).toEqual([
        { task: 'support-incident-ticket', deletedCount: 2, oldestBasisAt: daysBefore(3 * 365) },
        { task: 'support-ticket', deletedCount: 2, oldestBasisAt: daysBefore(365) },
      ]);
    });

    it('만든 지 1년이 지나도록 닫히지 않은 문의를 묶음마다 센다', async () => {
      await seed(
        ticket('bug-open', 'OPEN', { createdAt: daysBefore(365) }),
        ticket('bug-almost', 'OPEN', { createdAt: daysBefore(365, 1) }),
        ticket('bug-resolved', 'RESOLVED', { createdAt: daysBefore(400), closedAt: daysBefore(1) }),
        closed('bug-closed', 'BUG', daysBefore(364)),
        ticket('appeal-waiting', 'WAITING_OPERATOR', {
          category: 'APPEAL',
          createdAt: daysBefore(400),
        }),
      );
      const worker = suite.app.get(RetentionWorkerPrismaService);
      const count = (name: string) =>
        worker.$transaction((tx) => task(name).countClockNotStarted!({ tx, now: NOW }));

      await expect(count('support-ticket')).resolves.toBe(2);
      await expect(count('support-incident-ticket')).resolves.toBe(1);
    });
  });
});
