import { describe, expect, it } from 'vitest';
import {
  hideSupportTicketsRequestSchema,
  hideSupportTicketsResponseSchema,
  SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID,
  appendSupportTicketMessageRequestSchema,
  createSupportTicketRequestSchema,
  listSupportFaqQuerySchema,
  listSupportTicketsQuerySchema,
  replySupportTicketRequestSchema,
  resolveSupportTicketRequestSchema,
  supportFaqDetailResponseSchema,
  supportFaqListResponseSchema,
  supportTicketDetailResponseSchema,
  supportTicketListResponseSchema,
  supportTicketRateLimitErrorSchema,
  updateSupportTicketEmailReplyConsentRequestSchema,
  updateSupportTicketEmailReplyConsentResponseSchema,
} from '@repo/shared/support';

describe('support shared/API contract', () => {
  it('APPEAL ticket은 appealCategory를 필수로 요구하고 일반 문의는 optional로 둔다', () => {
    expect(
      createSupportTicketRequestSchema.safeParse({
        category: 'APPEAL',
        subject: '소명 요청',
        body: '소명을 요청합니다.',
        emailReplyConsent: true,
      }).success,
    ).toBe(false);

    expect(
      createSupportTicketRequestSchema.safeParse({
        category: 'APPEAL',
        appealCategory: 'REPORT_RESULT',
        subject: '신고 처리 이의 신청',
        body: '재검토를 요청합니다.',
      }).success,
    ).toBe(false);

    expect(
      createSupportTicketRequestSchema.parse({
        category: 'APPEAL',
        appealCategory: 'REPORT_RESULT',
        relatedEntityId: 'report-1',
        subject: '소명 요청',
        body: '소명을 요청합니다.',
      }),
    ).toMatchObject({
      category: 'APPEAL',
      appealCategory: 'REPORT_RESULT',
      relatedEntityId: 'report-1',
      emailReplyConsent: false,
    });

    expect(
      createSupportTicketRequestSchema.parse({
        category: 'ACCOUNT',
        subject: '계정 문의',
        body: '확인해주세요.',
      }),
    ).toMatchObject({ category: 'ACCOUNT', emailReplyConsent: false });
  });

  it('새 문의의 제목은 앞뒤 공백을 뺀 50자까지다', () => {
    const accepts = (subject: string) =>
      createSupportTicketRequestSchema.safeParse({ category: 'ACCOUNT', subject, body: '본문' })
        .success;

    expect(accepts('가'.repeat(50))).toBe(true);
    expect(accepts(` ${'가'.repeat(50)} `)).toBe(true);
    expect(accepts('가'.repeat(51))).toBe(false);
  });

  it('회원이 새로 쓰는 내용은 1,000자, 이의 신청은 2,000자, 운영자 답변은 4,000자까지다', () => {
    const words = (length: number) => '가'.repeat(length);
    const inquiry = { category: 'PRIVACY_REQUEST', subject: '제목' };
    const appeal = {
      category: 'APPEAL',
      appealCategory: 'SANCTION',
      subject: '이의',
      relatedEntityId: 'sanction.1',
    };
    const limits = [
      [createSupportTicketRequestSchema, inquiry, 1_000],
      [createSupportTicketRequestSchema, appeal, 2_000],
      [appendSupportTicketMessageRequestSchema, {}, 1_000],
      [replySupportTicketRequestSchema, {}, 4_000],
    ] as const;

    for (const [schema, rest, limit] of limits) {
      expect(schema.safeParse({ ...rest, body: ` ${words(limit)} ` }).success).toBe(true);
      const longer = schema.safeParse({ ...rest, body: words(limit + 1) });
      expect(longer.error?.issues.map(({ path }) => path)).toEqual([['body']]);
    }
  });

  it.each(['SANCTION', 'TEMPORARY_RESTRICTION'])(
    '%s 이의는 조치 고지를 relatedEntityId로 가리켜야 한다',
    (appealCategory) => {
      const appeal = { category: 'APPEAL', appealCategory, subject: '이의', body: '소명합니다.' };

      const missing = createSupportTicketRequestSchema.safeParse(appeal);
      expect(missing.error?.issues.map(({ path }) => path)).toEqual([['relatedEntityId']]);
      expect(
        createSupportTicketRequestSchema.safeParse({ ...appeal, relatedEntityId: 'sanction.1' })
          .success,
      ).toBe(true);
    },
  );

  it('일반 문의 만들기는 탈퇴 요청 표시를 어느 분류로도 받지 않는다', () => {
    const request = {
      subject: '탈퇴 요청',
      body: '탈퇴를 요청합니다.',
      relatedEntityId: SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID,
    };

    expect(
      createSupportTicketRequestSchema.safeParse({
        ...request,
        category: 'PRIVACY_REQUEST',
        relatedEntityId: null,
      }).success,
    ).toBe(true);
    for (const other of [
      { category: 'PRIVACY_REQUEST' },
      { category: 'ACCOUNT' },
      { category: 'APPEAL', appealCategory: 'SANCTION' },
    ]) {
      expect(
        createSupportTicketRequestSchema.safeParse({ ...request, ...other }).success,
        other.category,
      ).toBe(false);
    }
  });

  it('ticket message/reply/resolve/list/FAQ request schema를 고정한다', () => {
    expect(appendSupportTicketMessageRequestSchema.parse({ body: '추가 문의' })).toEqual({
      body: '추가 문의',
    });
    expect(replySupportTicketRequestSchema.parse({ body: '답변' })).toEqual({
      body: '답변',
      status: 'WAITING_USER',
    });
    expect(resolveSupportTicketRequestSchema.parse({})).toEqual({ status: 'RESOLVED' });
    expect(
      listSupportTicketsQuerySchema.parse({ status: 'OPEN', category: 'BUG', limit: '10' }),
    ).toEqual({ status: 'OPEN', category: 'BUG', limit: 10 });
    expect(listSupportFaqQuerySchema.parse({ category: 'OTHER' })).toEqual({ category: 'OTHER' });
  });

  it('목록 query는 묶음 둘만 받고, 지우기는 서로 다른 문의 1건에서 50건까지다', () => {
    for (const group of ['ACTIVE', 'CLOSED']) {
      expect(listSupportTicketsQuerySchema.parse({ group })).toMatchObject({ group });
    }
    expect(listSupportTicketsQuerySchema.parse({})).not.toHaveProperty('group');
    expect(listSupportTicketsQuerySchema.safeParse({ group: 'RESOLVED' }).success).toBe(false);

    const ids = (count: number) => Array.from({ length: count }, (_, index) => `ticket-${index}`);
    const accepts = (ticketIds: unknown) =>
      hideSupportTicketsRequestSchema.safeParse({ ticketIds }).success;
    expect([accepts(ids(1)), accepts(ids(50))]).toEqual([true, true]);
    for (const refused of [[], ids(51), ['ticket-1', ' ticket-1 '], [''], undefined]) {
      expect([refused, accepts(refused)]).toEqual([refused, false]);
    }
    expect(hideSupportTicketsResponseSchema.parse({ hiddenCount: 1 })).toEqual({ hiddenCount: 1 });
  });

  // The API before or after the one that sends the member's old choice of a mail.
  it('문의 응답은 메일 회신 칸이 없어도 읽는다', () => {
    const ticket = {
      id: 'ticket-1',
      category: 'BUG',
      subject: '버그 문의',
      status: 'OPEN',
      relatedEntityId: null,
      appealCategory: null,
      lastMessageAt: '2026-06-08T00:00:00.000Z',
      closedAt: null,
      createdAt: '2026-06-08T00:00:00.000Z',
      updatedAt: '2026-06-08T00:00:00.000Z',
    };
    expect(supportTicketDetailResponseSchema.parse({ ticket, messages: [] }).ticket).toEqual(
      ticket,
    );
  });

  it('FAQ 목록 query는 배치 위치 둘만 받고 위치 기본값을 schema에 두지 않는다', () => {
    expect(listSupportFaqQuerySchema.parse({ surface: 'LANDING' })).toEqual({ surface: 'LANDING' });
    expect(listSupportFaqQuerySchema.parse({ surface: 'SUPPORT_CENTER' })).toEqual({
      surface: 'SUPPORT_CENTER',
    });
    expect(listSupportFaqQuerySchema.parse({})).toEqual({});
    expect(listSupportFaqQuerySchema.safeParse({ surface: 'HOME' }).success).toBe(false);
    expect(listSupportFaqQuerySchema.safeParse({ published: 'false' }).success).toBe(false);
  });

  it('개인정보 요청 분류와 문의를 시작한 FAQ id를 받는다', () => {
    const request = {
      category: 'PRIVACY_REQUEST',
      subject: '열람 요청',
      body: '내 정보를 열람하고 싶어요.',
    };

    expect(createSupportTicketRequestSchema.parse(request)).toEqual({
      ...request,
      emailReplyConsent: false,
    });
    expect(
      createSupportTicketRequestSchema.parse({ ...request, sourceFaqArticleId: 'faq-1' }),
    ).toMatchObject({ sourceFaqArticleId: 'faq-1' });
    expect(
      createSupportTicketRequestSchema.safeParse({ ...request, sourceFaqArticleId: '' }).success,
    ).toBe(false);
    expect(listSupportTicketsQuerySchema.parse({ category: 'PRIVACY_REQUEST' })).toEqual({
      category: 'PRIVACY_REQUEST',
      limit: 20,
    });
  });

  it('작성 빈도 오류는 code와 다시 보낼 수 있는 시각을 담는다', () => {
    const error = { code: 'SUPPORT_TICKET_RATE_LIMITED', retryAt: '2026-06-08T01:00:00.000Z' };

    expect(
      supportTicketRateLimitErrorSchema.parse({
        success: false,
        error: '문의가 많아요.',
        ...error,
      }),
    ).toEqual(error);
    expect(supportTicketRateLimitErrorSchema.safeParse({ code: error.code }).success).toBe(false);
    expect(
      supportTicketRateLimitErrorSchema.safeParse({ ...error, code: 'TOO_MANY_REQUESTS' }).success,
    ).toBe(false);
  });

  it('메일 알림 동의는 켜기와 끄기만 받는다', () => {
    for (const emailReplyConsent of [true, false]) {
      expect(
        updateSupportTicketEmailReplyConsentRequestSchema.parse({ emailReplyConsent }),
      ).toEqual({ emailReplyConsent });
    }
    for (const body of [
      {},
      { emailReplyConsent: 'true' },
      { emailReplyConsent: null },
      { emailReplyConsent: true, status: 'CLOSED' },
      { emailReplyConsent: false, status: 'CLOSED' },
    ]) {
      expect(updateSupportTicketEmailReplyConsentRequestSchema.safeParse(body).success).toBe(false);
    }
  });

  it('list/detail/FAQ response는 ticket pointer와 공개 필드만 허용한다', () => {
    const ticket = {
      id: 'ticket-1',
      category: 'BUG',
      subject: '버그 문의',
      status: 'OPEN',
      relatedEntityId: null,
      appealCategory: null,
      emailReplyConsent: false,
      lastMessageAt: '2026-06-08T00:00:00.000Z',
      closedAt: null,
      createdAt: '2026-06-08T00:00:00.000Z',
      updatedAt: '2026-06-08T00:00:00.000Z',
    };
    const message = {
      id: 'message-1',
      ticketId: 'ticket-1',
      senderType: 'USER',
      body: '문의 본문',
      createdAt: '2026-06-08T00:00:00.000Z',
    };

    expect(
      supportTicketListResponseSchema.parse({
        items: [ticket],
        pageInfo: { hasNextPage: false, nextCursor: null },
      }),
    ).toEqual({ items: [ticket], pageInfo: { hasNextPage: false, nextCursor: null } });
    expect(supportTicketDetailResponseSchema.parse({ ticket, messages: [message] })).toEqual({
      ticket,
      messages: [message],
    });
    expect(updateSupportTicketEmailReplyConsentResponseSchema.parse({ ticket })).toEqual({
      ticket,
    });
    // A subject written before the limit became 50 is still read whole.
    const longSubject = { ...ticket, subject: '가'.repeat(120) };
    expect(
      supportTicketDetailResponseSchema.parse({ ticket: longSubject, messages: [message] }).ticket,
    ).toEqual(longSubject);
    const privacyTicket = { ...ticket, category: 'PRIVACY_REQUEST' };
    expect(
      supportTicketDetailResponseSchema.parse({ ticket: privacyTicket, messages: [message] })
        .ticket,
    ).toEqual(privacyTicket);

    const faq = {
      id: 'faq-1',
      category: 'OTHER',
      question: '질문',
      answer: '답변',
    };
    expect(supportFaqListResponseSchema.parse({ items: [faq] })).toEqual({ items: [faq] });
    expect(supportFaqDetailResponseSchema.parse({ item: faq })).toEqual({ item: faq });
    expect(
      supportFaqListResponseSchema.safeParse({
        items: [{ ...faq, published: true, sortOrder: 1 }],
      }).success,
    ).toBe(false);
  });

  it('response schema는 unknown raw support/email payload key를 거절한다', () => {
    const ticket = {
      id: 'ticket-1',
      category: 'BUG',
      subject: '버그 문의',
      status: 'OPEN',
      relatedEntityId: null,
      appealCategory: null,
      emailReplyConsent: false,
      lastMessageAt: '2026-06-08T00:00:00.000Z',
      closedAt: null,
      createdAt: '2026-06-08T00:00:00.000Z',
      updatedAt: '2026-06-08T00:00:00.000Z',
      email: 'user@example.com',
    };

    expect(
      supportTicketListResponseSchema.safeParse({
        items: [ticket],
        pageInfo: { hasNextPage: false, nextCursor: null },
      }).success,
    ).toBe(false);
  });

  it('문의 상세는 결정된 이의에만 최종 결정을 싣고 목록에는 싣지 않는다', () => {
    const appeal = {
      id: 'ticket-1',
      category: 'APPEAL',
      subject: '정지에 이의가 있어요',
      status: 'CLOSED',
      relatedEntityId: 'sanction.sanction-1',
      appealCategory: 'SANCTION',
      emailReplyConsent: false,
      lastMessageAt: '2026-12-25T00:00:00.000Z',
      closedAt: '2026-12-25T00:00:00.000Z',
      createdAt: '2026-12-24T00:00:00.000Z',
      updatedAt: '2026-12-25T00:00:00.000Z',
    };
    const appealDecision = { outcome: 'REVOKED', decidedAt: '2026-12-25T00:00:00.000Z' };

    expect(supportTicketDetailResponseSchema.parse({ ticket: appeal, messages: [] })).toEqual({
      ticket: appeal,
      messages: [],
    });
    const decided = { ticket: { ...appeal, appealDecision }, messages: [] };
    expect(supportTicketDetailResponseSchema.parse(decided)).toEqual(decided);
    expect(
      supportTicketDetailResponseSchema.safeParse({
        ticket: { ...appeal, appealDecision: { ...appealDecision, reason: '운영 메모' } },
        messages: [],
      }).success,
    ).toBe(false);
    expect(
      supportTicketListResponseSchema.safeParse({
        items: [{ ...appeal, appealDecision }],
        pageInfo: { hasNextPage: false, nextCursor: null },
      }).success,
    ).toBe(false);
  });
});
