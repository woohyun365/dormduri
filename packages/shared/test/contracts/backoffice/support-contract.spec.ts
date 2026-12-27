import { describe, expect, it } from 'vitest';
import {
  backofficeFaqArticleCreateRequestSchema,
  backofficeFaqArticleDetailResponseSchema,
  backofficeFaqArticleListQuerySchema,
  backofficeFaqArticleListResponseSchema,
  backofficeFaqArticleUpdateRequestSchema,
  backofficeFaqPublicationRequestSchema,
  backofficeSupportInquiryStatsQuerySchema,
  backofficeSupportInquiryStatsResponseSchema,
  backofficeSupportTicketCommandResponseSchema,
  backofficeSupportTicketDetailResponseSchema,
  backofficeSupportTicketQueueQuerySchema,
  backofficeSupportTicketQueueResponseSchema,
  backofficeSupportTicketReplyRequestSchema,
  backofficeSupportTicketResolveRequestSchema,
  backofficeSupportTicketStateResponseSchema,
} from '@repo/shared/backoffice';
import { supportTicketCategorySchema } from '@repo/shared/support';

const TIME = '2026-06-08T00:00:00.000Z';
const DUE = '2026-06-18T14:59:59.999Z';

const queueRow = {
  id: 'ticket-1',
  category: 'BUG',
  status: 'WAITING_OPERATOR',
  createdAt: TIME,
  lastMessageAt: TIME,
  appealCategory: null,
  privacyRequestDueAt: null,
};
const noNextPage = { hasNextPage: false, nextCursor: null };

function parsesQueueRow(row: Record<string, unknown>) {
  return backofficeSupportTicketQueueResponseSchema.safeParse({
    items: [row],
    pageInfo: noNextPage,
  }).success;
}

describe('backoffice support queue contract', () => {
  it('reads the queue with defaults and with every filter', () => {
    expect(backofficeSupportTicketQueueQuerySchema.parse({})).toEqual({
      sort: 'LONGEST_WAIT',
      limit: 50,
    });
    expect(
      backofficeSupportTicketQueueQuerySchema.parse({
        status: 'WAITING_OPERATOR',
        category: 'APPEAL',
        appealCategory: 'SANCTION',
        minWaitSeconds: '86400',
        limit: '100',
      }),
    ).toEqual({
      status: 'WAITING_OPERATOR',
      category: 'APPEAL',
      appealCategory: 'SANCTION',
      minWaitSeconds: 86_400,
      sort: 'LONGEST_WAIT',
      limit: 100,
    });
    for (const query of [{ limit: '101' }, { minWaitSeconds: '-1' }, { requester: 'user-1' }]) {
      expect(backofficeSupportTicketQueueQuerySchema.safeParse(query).success).toBe(false);
    }
  });

  it('filters and sorts by the privacy request deadline only inside that category', () => {
    const query = { category: 'PRIVACY_REQUEST', dueWithinDays: '3', sort: 'PRIVACY_REQUEST_DUE' };

    expect(backofficeSupportTicketQueueQuerySchema.parse(query)).toMatchObject({
      dueWithinDays: 3,
      sort: 'PRIVACY_REQUEST_DUE',
    });
    for (const refused of [
      { ...query, category: 'BUG' },
      { dueWithinDays: '3' },
      { sort: 'PRIVACY_REQUEST_DUE' },
      { ...query, dueWithinDays: '11' },
    ]) {
      expect(backofficeSupportTicketQueueQuerySchema.safeParse(refused).success).toBe(false);
    }
  });

  it('reads what waits for an operator only without a status or a deadline', () => {
    expect(
      backofficeSupportTicketQueueQuerySchema.parse({ awaitingOperator: 'true', category: 'BUG' }),
    ).toMatchObject({ awaitingOperator: true, category: 'BUG' });
    expect(
      backofficeSupportTicketQueueQuerySchema.parse({
        awaitingOperator: 'false',
        status: 'WAITING_USER',
      }),
    ).toMatchObject({ awaitingOperator: false, status: 'WAITING_USER' });
    for (const refused of [
      { awaitingOperator: 'yes' },
      { awaitingOperator: 'true', status: 'OPEN' },
      { awaitingOperator: 'true', category: 'PRIVACY_REQUEST', dueWithinDays: '3' },
      { awaitingOperator: 'true', category: 'PRIVACY_REQUEST', sort: 'PRIVACY_REQUEST_DUE' },
    ]) {
      expect([refused, backofficeSupportTicketQueueQuerySchema.safeParse(refused).success]).toEqual(
        [refused, false],
      );
    }
  });

  it('filters by the appeal kind only inside appeals', () => {
    for (const query of [
      { appealCategory: 'SANCTION' },
      { category: 'BUG', appealCategory: 'SANCTION' },
    ]) {
      expect(backofficeSupportTicketQueueQuerySchema.safeParse(query).success).toBe(false);
    }
  });

  it('a queue row carries no subject, body, requester or contact', () => {
    expect(parsesQueueRow(queueRow)).toBe(true);
    for (const extra of [
      { subject: '제목' },
      { body: '본문' },
      { requesterUserId: 'user-1' },
      { email: 'user@example.com' },
      { relatedEntityId: 'report-1' },
    ]) {
      expect([extra, parsesQueueRow({ ...queueRow, ...extra })]).toEqual([extra, false]);
    }
  });

  it('a privacy request and only a privacy request has a deadline', () => {
    expect(
      parsesQueueRow({ ...queueRow, category: 'PRIVACY_REQUEST', privacyRequestDueAt: DUE }),
    ).toBe(true);
    expect(parsesQueueRow({ ...queueRow, category: 'PRIVACY_REQUEST' })).toBe(false);
    expect(parsesQueueRow({ ...queueRow, privacyRequestDueAt: DUE })).toBe(false);
  });
});

describe('backoffice support ticket contract', () => {
  const ticket = {
    ...queueRow,
    subject: '버그 문의',
    requesterUserId: 'user-1',
    relatedEntityId: null,
    closedAt: null,
    statusChangedAt: TIME,
  };
  const memberMessage = {
    id: 'message-1',
    senderType: 'USER',
    operatorDisplayName: null,
    body: '문의 본문',
    createdAt: TIME,
  };

  function parsesDetail(input: { ticket?: object; message?: object }) {
    return backofficeSupportTicketDetailResponseSchema.safeParse({
      ticket: { ...ticket, ...input.ticket },
      messages: [{ ...memberMessage, ...input.message }],
    }).success;
  }

  it('the detail carries the thread, the member id and the name of the operator who wrote', () => {
    const detail = {
      ticket,
      messages: [
        memberMessage,
        {
          ...memberMessage,
          id: 'message-2',
          senderType: 'OPERATOR',
          operatorDisplayName: '운영 A',
        },
        // The audit row that names the operator is erased before the message is.
        { ...memberMessage, id: 'message-3', senderType: 'OPERATOR' },
      ],
    };
    expect(backofficeSupportTicketDetailResponseSchema.parse(detail)).toEqual(detail);
  });

  it('the detail refuses member contacts, sender ids and an operator name on a member message', () => {
    expect(parsesDetail({ ticket: { email: 'user@example.com' } })).toBe(false);
    expect(parsesDetail({ ticket: { requesterName: '회원' } })).toBe(false);
    expect(parsesDetail({ message: { senderUserId: 'user-1' } })).toBe(false);
    expect(parsesDetail({ message: { operatorDisplayName: '운영 A' } })).toBe(false);
    expect(parsesDetail({ ticket: { privacyRequestDueAt: DUE } })).toBe(false);
  });

  it('the check of an open ticket refuses anything the member wrote or that names them', () => {
    const state = { status: 'WAITING_OPERATOR', statusChangedAt: TIME };
    expect(backofficeSupportTicketStateResponseSchema.parse(state)).toEqual(state);
    for (const extra of [{ subject: '제목' }, { messages: [] }, { requesterUserId: 'user-1' }])
      expect(
        backofficeSupportTicketStateResponseSchema.safeParse({ ...state, ...extra }).success,
      ).toBe(false);
  });

  it('a reply, resolve or close answers with the state only', () => {
    const body = {
      ticketId: 'ticket-1',
      status: 'CLOSED',
      closedAt: TIME,
      statusChangedAt: TIME,
    };
    expect(backofficeSupportTicketCommandResponseSchema.parse(body)).toEqual(body);
    expect(
      backofficeSupportTicketCommandResponseSchema.safeParse({ ...body, subject: '제목' }).success,
    ).toBe(false);
  });
});

describe('backoffice support ticket requests', () => {
  it('a reply and a resolve name the state the operator read', () => {
    expect(
      backofficeSupportTicketReplyRequestSchema.parse({
        body: '답변',
        expectedStatusChangedAt: TIME,
      }),
    ).toEqual({ body: '답변', status: 'WAITING_USER', expectedStatusChangedAt: TIME });
    expect(
      backofficeSupportTicketResolveRequestSchema.parse({
        status: 'CLOSED',
        expectedStatusChangedAt: TIME,
      }),
    ).toEqual({ status: 'CLOSED', expectedStatusChangedAt: TIME });

    expect(backofficeSupportTicketReplyRequestSchema.safeParse({ body: '답변' }).success).toBe(
      false,
    );
    expect(backofficeSupportTicketResolveRequestSchema.safeParse({}).success).toBe(false);
    expect(
      backofficeSupportTicketResolveRequestSchema.safeParse({
        expectedStatusChangedAt: TIME,
        note: '메모',
      }).success,
    ).toBe(false);
  });
});

describe('backoffice FAQ contract', () => {
  const content = {
    category: 'PRIVACY_REQUEST',
    question: '내 정보를 열람하려면 어떻게 하나요?',
    answer: '고객센터에서 개인정보 요청으로 문의해 주세요.',
    placements: [
      { surface: 'SUPPORT_CENTER', sortOrder: 10 },
      { surface: 'LANDING', sortOrder: 0 },
    ],
  };
  const row = {
    id: 'faq-1',
    category: content.category,
    question: content.question,
    placements: content.placements,
    published: false,
    createdAt: TIME,
    updatedAt: TIME,
  };

  it('creates and edits an article with at most one placement per surface', () => {
    expect(backofficeFaqArticleCreateRequestSchema.parse(content)).toEqual(content);
    expect(
      backofficeFaqArticleCreateRequestSchema.parse({ ...content, placements: [] }).placements,
    ).toEqual([]);
    for (const change of [
      { placements: [content.placements[0], content.placements[0]] },
      { placements: [{ surface: 'HOME', sortOrder: 0 }] },
      { placements: [{ surface: 'LANDING', sortOrder: -1 }] },
      { placements: [{ surface: 'LANDING', sortOrder: 10_000 }] },
      { question: ' ' },
      { answer: '' },
      { question: '가'.repeat(201) },
      { answer: '가'.repeat(4_001) },
      { published: true },
    ]) {
      expect(
        backofficeFaqArticleCreateRequestSchema.safeParse({ ...content, ...change }).success,
      ).toBe(false);
    }
  });

  it('an edit and a publication name the version the operator read', () => {
    expect(
      backofficeFaqArticleUpdateRequestSchema.parse({ ...content, expectedUpdatedAt: TIME }),
    ).toEqual({ ...content, expectedUpdatedAt: TIME });
    expect(backofficeFaqArticleUpdateRequestSchema.safeParse(content).success).toBe(false);
    for (const published of [true, false]) {
      const body = { published, expectedUpdatedAt: TIME };
      expect(backofficeFaqPublicationRequestSchema.parse(body)).toEqual(body);
    }
    expect(backofficeFaqPublicationRequestSchema.safeParse({ published: true }).success).toBe(
      false,
    );
  });

  it('lists articles by category, surface and publication and reads one with its answer', () => {
    expect(
      backofficeFaqArticleListQuerySchema.parse({
        category: 'BUG',
        surface: 'LANDING',
        published: 'false',
      }),
    ).toEqual({ category: 'BUG', surface: 'LANDING', published: false });
    expect(backofficeFaqArticleListQuerySchema.parse({})).toEqual({});
    expect(backofficeFaqArticleListQuerySchema.safeParse({ published: 'no' }).success).toBe(false);

    expect(backofficeFaqArticleListResponseSchema.parse({ articles: [row] })).toEqual({
      articles: [row],
    });
    const detail = { article: { ...row, answer: content.answer } };
    expect(backofficeFaqArticleDetailResponseSchema.parse(detail)).toEqual(detail);
  });
});

describe('backoffice inquiry statistics contract', () => {
  const categories = supportTicketCategorySchema.options.map((category) => ({
    category,
    ticketCount: 0,
  }));
  const stats = {
    days: 30,
    from: '2026-05-09T00:00:00.000Z',
    to: TIME,
    categories,
    faqArticles: [
      { articleId: 'faq-1', category: 'OTHER', question: '질문', published: true, ticketCount: 2 },
    ],
  };

  it('counts a period of 7, 30 or 90 days', () => {
    expect(backofficeSupportInquiryStatsQuerySchema.parse({})).toEqual({ days: 30 });
    for (const days of [7, 30, 90]) {
      expect(backofficeSupportInquiryStatsQuerySchema.parse({ days: String(days) })).toEqual({
        days,
      });
    }
    expect(backofficeSupportInquiryStatsQuerySchema.safeParse({ days: '14' }).success).toBe(false);
  });

  it('has one line per category and no ticket content or requester', () => {
    expect(backofficeSupportInquiryStatsResponseSchema.parse(stats)).toEqual(stats);
    for (const change of [
      { categories: categories.slice(1) },
      { categories: [...categories.slice(1), categories[1]] },
      { tickets: [{ id: 'ticket-1' }] },
      { faqArticles: [{ ...stats.faqArticles[0], requesterUserId: 'user-1' }] },
      { faqArticles: [{ ...stats.faqArticles[0], ticketCount: -1 }] },
    ]) {
      expect(
        backofficeSupportInquiryStatsResponseSchema.safeParse({ ...stats, ...change }).success,
      ).toBe(false);
    }
  });
});
