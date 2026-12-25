import { describe, expect, it, vi, type Mocked } from 'vitest';

vi.mock('@repo/database/sql', () => ({
  getCurrentTimestamp: vi.fn(() => ({})),
}));

import { CreateSupportTicketCommand } from './create-support-ticket.command.js';
import type { PrismaService } from '../../platform/database/prisma.service.js';
import type { SupportNotificationService } from '../notifications/support-notification.service.js';
import type {
  SupportTicketMessageRecord,
  SupportTicketRecord,
  SupportTicketRepository,
} from '../repositories/support-ticket.repository.js';

const now = new Date('2026-06-08T00:00:00.000Z');
const ticket = {
  id: 'ticket-1',
  requesterUserId: 'user-1',
  category: 'BUG',
  subject: '버그 문의',
  status: 'OPEN',
  relatedEntityId: null,
  appealCategory: null,
  emailReplyConsent: true,
  lastMessageAt: now,
  closedAt: null,
  createdAt: now,
  updatedAt: now,
} satisfies SupportTicketRecord;
const message = {
  id: 'message-1',
  ticketId: 'ticket-1',
  senderType: 'USER',
  senderUserId: 'user-1',
  body: '문의 본문',
  createdAt: now,
} satisfies SupportTicketMessageRecord;

function setup() {
  const tx = {} as never;
  const runSerializableTransaction = vi.fn((operation: (txArg: typeof tx) => unknown) =>
    Promise.resolve(operation(tx)),
  );
  const prisma = {
    getDatabaseNow: vi.fn().mockResolvedValue(now),
    runSerializableTransaction,
  } as unknown as PrismaService;
  const createTicketWithMessage = vi.fn().mockResolvedValue({ ticket, message });
  const findOwnedReportCase = vi.fn().mockResolvedValue({ id: 'report-1' });
  const findOwnedEnforcementNotice = vi
    .fn()
    .mockResolvedValue({ id: 'participant-1', operatorAuditEventId: 'audit-1' });
  const findEnforcementAppeal = vi.fn().mockResolvedValue(null);
  const isFromAppealDecision = vi.fn().mockResolvedValue(false);
  const listRecentTicketCreatedAts = vi.fn().mockResolvedValue([]);
  const findPublishedFaqArticle = vi.fn().mockResolvedValue({ id: 'faq-1' });
  const repository = {
    createTicketWithMessage,
    findOwnedReportCase,
    findOwnedEnforcementNotice,
    findEnforcementAppeal,
    isFromAppealDecision,
    listRecentTicketCreatedAts,
    findPublishedFaqArticle,
  } as unknown as Mocked<SupportTicketRepository>;
  const appendTicketCreated = vi.fn().mockResolvedValue({ notificationId: 'n-1', created: true });
  const notificationService = {
    appendTicketCreated,
  } as unknown as Mocked<SupportNotificationService>;
  const command = new CreateSupportTicketCommand(prisma, repository, notificationService);

  return {
    command,
    createTicketWithMessage,
    appendTicketCreated,
    runSerializableTransaction,
    tx,
    findOwnedReportCase,
    findOwnedEnforcementNotice,
    findEnforcementAppeal,
    isFromAppealDecision,
    listRecentTicketCreatedAts,
    findPublishedFaqArticle,
  };
}

describe('CreateSupportTicketCommand', () => {
  it('ticket/message 생성과 support notification append를 같은 transaction에 요청한다', async () => {
    const { command, createTicketWithMessage, appendTicketCreated, tx } = setup();

    const response = await command.execute({
      authUser: { id: 'user-1', gender: 'M', campus: 'CHUNCHEON' },
      request: {
        category: 'BUG',
        subject: '버그 문의',
        body: '문의 본문',
        emailReplyConsent: true,
      },
    });

    expect(createTicketWithMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        client: tx,
        requesterUserId: 'user-1',
        category: 'BUG',
        subject: '버그 문의',
        body: '문의 본문',
        relatedEntityId: undefined,
        appealCategory: undefined,
        emailReplyConsent: true,
        now,
      }),
    );
    expect(appendTicketCreated).toHaveBeenCalledWith({
      tx,
      requesterUserId: 'user-1',
      supportTicketId: 'ticket-1',
      category: 'BUG',
      occurredAt: now,
    });
    expect(response).toMatchObject({ ticket: { id: 'ticket-1', status: 'OPEN' } });
  });

  it('REPORT_RESULT 이의 신청은 본인 신고 내역과 연결된 경우에만 ticket을 생성한다', async () => {
    const { command, createTicketWithMessage, findOwnedReportCase, tx } = setup();

    await command.execute({
      authUser: { id: 'user-1', gender: 'M', campus: 'CHUNCHEON' },
      request: {
        category: 'APPEAL',
        appealCategory: 'REPORT_RESULT',
        relatedEntityId: 'report-1',
        subject: '신고 처리 이의 신청',
        body: '재검토를 요청합니다.',
        emailReplyConsent: false,
      },
    });

    expect(findOwnedReportCase).toHaveBeenCalledWith({
      client: tx,
      reportCaseId: 'report-1',
      requesterUserId: 'user-1',
    });
    expect(createTicketWithMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'APPEAL',
        appealCategory: 'REPORT_RESULT',
        relatedEntityId: 'report-1',
      }),
    );
  });

  it('REPORT_RESULT 이의 신청의 신고 내역이 본인 소유가 아니면 ticket을 만들지 않는다', async () => {
    const { command, createTicketWithMessage, findOwnedReportCase } = setup();
    findOwnedReportCase.mockResolvedValueOnce(null);

    await expect(
      command.execute({
        authUser: { id: 'user-1', gender: 'M', campus: 'CHUNCHEON' },
        request: {
          category: 'APPEAL',
          appealCategory: 'REPORT_RESULT',
          relatedEntityId: 'other-report-1',
          subject: '신고 처리 이의 신청',
          body: '재검토를 요청합니다.',
          emailReplyConsent: false,
        },
      }),
    ).rejects.toHaveProperty('response.code', 'SUPPORT_RELATED_REPORT_NOT_FOUND');

    expect(createTicketWithMessage).not.toHaveBeenCalled();
  });

  it('SANCTION/TEMPORARY_RESTRICTION 이의 신청이 제재 내역과 연결되면 소유권을 확인한다', async () => {
    const { command, createTicketWithMessage, findOwnedEnforcementNotice, tx } = setup();

    await command.execute({
      authUser: { id: 'user-1', gender: 'M', campus: 'CHUNCHEON' },
      request: {
        category: 'APPEAL',
        appealCategory: 'SANCTION',
        relatedEntityId: 'sanction.sanction-1',
        subject: '이용 제한 이의 신청',
        body: '재검토를 요청합니다.',
        emailReplyConsent: false,
      },
    });

    expect(findOwnedEnforcementNotice).toHaveBeenCalledWith({
      client: tx,
      enforcementNoticeId: 'sanction.sanction-1',
      requesterUserId: 'user-1',
    });
    expect(createTicketWithMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'APPEAL',
        appealCategory: 'SANCTION',
        relatedEntityId: 'sanction.sanction-1',
      }),
    );
  });

  it('SANCTION 이의 신청의 제재 내역이 본인 소유가 아니면 ticket을 만들지 않는다', async () => {
    const { command, createTicketWithMessage, findOwnedEnforcementNotice } = setup();
    findOwnedEnforcementNotice.mockResolvedValueOnce(null);

    await expect(
      command.execute({
        authUser: { id: 'user-1', gender: 'M', campus: 'CHUNCHEON' },
        request: {
          category: 'APPEAL',
          appealCategory: 'SANCTION',
          relatedEntityId: 'sanction.other-sanction-1',
          subject: '이용 제한 이의 신청',
          body: '재검토를 요청합니다.',
          emailReplyConsent: false,
        },
      }),
    ).rejects.toHaveProperty('response.code', 'SUPPORT_RELATED_ENFORCEMENT_NOTICE_NOT_FOUND');

    expect(createTicketWithMessage).not.toHaveBeenCalled();
  });

  it.each(['SANCTION', 'TEMPORARY_RESTRICTION'] as const)(
    '%s 이의는 조치를 가리켜야 하고 이미 이의를 낸 조치면 ticket을 만들지 않는다',
    async (appealCategory) => {
      const { command, createTicketWithMessage, findEnforcementAppeal, tx } = setup();
      const appeal = (relatedEntityId?: string) =>
        command.execute({
          authUser: { id: 'user-1', gender: 'M', campus: 'CHUNCHEON' },
          request: {
            category: 'APPEAL',
            appealCategory,
            relatedEntityId,
            subject: '이용 제한 이의 신청',
            body: '재검토를 요청합니다.',
            emailReplyConsent: false,
          },
        });

      await expect(appeal()).rejects.toMatchObject({
        status: 400,
        response: { code: 'SUPPORT_RELATED_ENFORCEMENT_NOTICE_REQUIRED' },
      });
      findEnforcementAppeal.mockResolvedValueOnce({ id: 'ticket-0' });
      await expect(appeal('sanction.sanction-1')).rejects.toMatchObject({
        status: 409,
        response: { code: 'SUPPORT_APPEAL_ALREADY_SUBMITTED' },
      });

      expect(findEnforcementAppeal).toHaveBeenCalledExactlyOnceWith({
        client: tx,
        enforcementNoticeId: 'sanction.sanction-1',
        requesterUserId: 'user-1',
      });
      expect(createTicketWithMessage).not.toHaveBeenCalled();
    },
  );

  it.each(['SUSPENDED', 'BANNED'] as const)(
    '%s 회원의 새 문의는 이의와 개인정보 요청만 받고 나머지는 transaction 전에 거절한다',
    async (restriction) => {
      const { command, createTicketWithMessage, runSerializableTransaction } = setup();
      const create = (category: 'BUG' | 'ACCOUNT' | 'PRIVACY_REQUEST') =>
        command.execute({
          authUser: { id: 'user-1', gender: 'M', campus: 'CHUNCHEON', restriction },
          request: { category, subject: '문의', body: '문의 본문', emailReplyConsent: false },
        });

      for (const category of ['BUG', 'ACCOUNT'] as const) {
        await expect(create(category)).rejects.toMatchObject({
          status: 403,
          response: { code: 'SUPPORT_TICKET_CATEGORY_RESTRICTED' },
        });
      }
      expect(runSerializableTransaction).not.toHaveBeenCalled();

      await create('PRIVACY_REQUEST');
      expect(createTicketWithMessage).toHaveBeenCalledTimes(1);
    },
  );

  it('한도를 채운 회원의 문의는 다시 보낼 시각과 함께 거절하고 ticket을 만들지 않는다', async () => {
    const {
      command,
      createTicketWithMessage,
      appendTicketCreated,
      listRecentTicketCreatedAts,
      findOwnedReportCase,
      tx,
    } = setup();
    listRecentTicketCreatedAts.mockResolvedValueOnce(
      [10, 20, 30, 40, 50].map((minutes) => new Date(now.getTime() - minutes * 60_000)),
    );

    await expect(
      command.execute({
        authUser: { id: 'user-1', gender: 'M', campus: 'CHUNCHEON' },
        request: {
          category: 'APPEAL',
          appealCategory: 'REPORT_RESULT',
          relatedEntityId: 'report-1',
          subject: '신고 처리 이의 신청',
          body: '재검토를 요청합니다.',
          emailReplyConsent: false,
        },
      }),
    ).rejects.toMatchObject({
      status: 429,
      response: {
        code: 'SUPPORT_TICKET_RATE_LIMITED',
        retryAt: '2026-06-08T00:10:00.000Z',
        retryAfterSeconds: 600,
      },
    });

    expect(listRecentTicketCreatedAts).toHaveBeenCalledExactlyOnceWith({
      client: tx,
      requesterUserId: 'user-1',
      since: new Date('2026-06-07T00:00:00.000Z'),
      limit: 10,
    });
    expect(findOwnedReportCase).not.toHaveBeenCalled();
    expect(createTicketWithMessage).not.toHaveBeenCalled();
    expect(appendTicketCreated).not.toHaveBeenCalled();
  });

  it.each([
    { name: '게시된 FAQ면 저장한다', article: { id: 'faq-1' }, saved: 'faq-1' },
    { name: '없거나 내린 FAQ면 비우고 문의는 받는다', article: null, saved: null },
  ])('출발 FAQ id는 $name', async ({ article, saved }) => {
    const { command, createTicketWithMessage, findPublishedFaqArticle, tx } = setup();
    findPublishedFaqArticle.mockResolvedValueOnce(article);

    await command.execute({
      authUser: { id: 'user-1', gender: 'M', campus: 'CHUNCHEON' },
      request: {
        category: 'BUG',
        subject: '버그 문의',
        body: '문의 본문',
        emailReplyConsent: false,
        sourceFaqArticleId: 'faq-1',
      },
    });

    expect(findPublishedFaqArticle).toHaveBeenCalledWith({ client: tx, articleId: 'faq-1' });
    expect(createTicketWithMessage).toHaveBeenCalledWith(
      expect.objectContaining({ sourceFaqArticleId: saved }),
    );
  });

  it('notification append 실패는 command 실패로 전파되어 transaction rollback 대상이 된다', async () => {
    const { command, createTicketWithMessage, appendTicketCreated, runSerializableTransaction } =
      setup();
    appendTicketCreated.mockRejectedValueOnce(new Error('notification append failed'));

    await expect(
      command.execute({
        authUser: { id: 'user-1', gender: 'M', campus: 'CHUNCHEON' },
        request: {
          category: 'BUG',
          subject: '버그 문의',
          body: '문의 본문',
          emailReplyConsent: true,
        },
      }),
    ).rejects.toThrow('notification append failed');

    expect(runSerializableTransaction).toHaveBeenCalledTimes(1);
    expect(createTicketWithMessage).toHaveBeenCalledTimes(1);
    expect(appendTicketCreated).toHaveBeenCalledTimes(1);
  });
});
