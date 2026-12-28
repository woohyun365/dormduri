import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getWebEnv } from '@/config/env';
import {
  createBffRequest as createRequest,
  firstFetchInit,
  firstFetchInput,
  stubJsonFetch,
} from '../../../test/bff-route';
import { GET as getBookmarks } from '../bookmarks/route';
import {
  DELETE as deleteBookmark,
  POST as createBookmark,
} from '../bookmarks/[targetUserId]/route';
import { GET as listBlocks } from '../blocks/route';
import { DELETE as deleteBlock, POST as createBlock } from '../blocks/[targetUserId]/route';
import { GET as listReports, POST as createReport } from '../reports/route';
import * as reportDetailRoute from '../reports/[reportId]/route';
import { GET as listEnforcements } from '../enforcements/route';
import * as enforcementDetailRoute from '../enforcements/[enforcementNoticeId]/route';
import { GET as getRecordSummary } from '../records/summary/route';
import { GET as listSupportFaq } from '../support/faq/route';
import { GET as listSupportTickets, POST as createSupportTicket } from '../support/tickets/route';
import { GET as getSupportTicket } from '../support/tickets/[ticketId]/route';
import { POST as appendSupportTicketMessage } from '../support/tickets/[ticketId]/messages/route';
import { PATCH as changeSupportTicketMail } from '../support/tickets/[ticketId]/email-reply-consent/route';
import { GET as listNotifications } from '../notifications/route';
import { GET as getNotificationUnreadCount } from '../notifications/unread-count/route';
import { POST as markNotificationTargetRead } from '../notifications/read-target/route';
import { POST as markAllNotificationsRead } from '../notifications/read-all/route';
import { POST as markNotificationRead } from '../notifications/[notificationId]/read/route';

const AUTH_TOKEN = `v1.session-social-safety.${'a'.repeat(43)}`;
const APP_ORIGIN = new URL(getWebEnv().appUrl).origin;

describe('social-safety/support/notification BFF forwarding routes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('bookmark list는 query와 opaque auth cookie를 upstream API로 전달한다', async () => {
    const fetchMock = stubJsonFetch({
      items: [],
      pageInfo: { hasNextPage: false, nextCursor: null },
      emptyState: { code: 'NO_BOOKMARKS' },
      sort: 'MATCH_SCORE',
      serverTime: '2026-06-08T00:00:00.000Z',
    });
    const request = createRequest('/api/bookmarks?sort=MATCH_SCORE&cursor=c1&limit=10', {
      headers: {
        Cookie: `auth-token=${AUTH_TOKEN}`,
        'x-forwarded-for': '203.0.113.10',
        'user-agent': 'vitest',
      },
    });

    const response = await getBookmarks(request);

    expect(firstFetchInput(fetchMock)).toBe(
      'http://localhost:4000/api/bookmarks?sort=MATCH_SCORE&cursor=c1&limit=10',
    );
    expect(firstFetchInit(fetchMock)).toEqual(
      expect.objectContaining({
        method: 'GET',
        cache: 'no-store',
        headers: expect.objectContaining({
          Authorization: `Bearer ${AUTH_TOKEN}`,
          'x-forwarded-for': '203.0.113.10',
          'user-agent': 'vitest',
        }),
      }),
    );
    await expect(response.json()).resolves.toMatchObject({ sort: 'MATCH_SCORE' });
  });

  it('bookmark target routes는 path segment를 encode하고 body를 만들지 않는다', async () => {
    const createFetchMock = stubJsonFetch({ created: true });
    const createRequestInput = createRequest('/api/bookmarks/user%201%2F2', {
      method: 'POST',
      headers: { Cookie: `auth-token=${AUTH_TOKEN}` },
    });

    const createResponse = await createBookmark(createRequestInput, {
      params: Promise.resolve({ targetUserId: 'user 1/2' }),
    });

    expect(firstFetchInput(createFetchMock)).toBe(
      'http://localhost:4000/api/bookmarks/user%201%2F2',
    );
    expect(firstFetchInit(createFetchMock)).toEqual(
      expect.objectContaining({
        method: 'POST',
        cache: 'no-store',
        headers: expect.objectContaining({ Authorization: `Bearer ${AUTH_TOKEN}` }),
      }),
    );
    expect(firstFetchInit(createFetchMock)).not.toHaveProperty('body');
    await expect(createResponse.json()).resolves.toEqual({ created: true });

    vi.unstubAllGlobals();
    const deleteFetchMock = stubJsonFetch({ deleted: true });
    const deleteRequestInput = createRequest('/api/bookmarks/user%201%2F2', {
      method: 'DELETE',
      headers: { Cookie: `auth-token=${AUTH_TOKEN}` },
    });

    await deleteBookmark(deleteRequestInput, {
      params: Promise.resolve({ targetUserId: 'user 1/2' }),
    });

    expect(firstFetchInput(deleteFetchMock)).toBe(
      'http://localhost:4000/api/bookmarks/user%201%2F2',
    );
    expect(firstFetchInit(deleteFetchMock)).toEqual(
      expect.objectContaining({
        method: 'DELETE',
        cache: 'no-store',
        headers: expect.objectContaining({ Authorization: `Bearer ${AUTH_TOKEN}` }),
      }),
    );
    expect(firstFetchInit(deleteFetchMock)).not.toHaveProperty('body');
  });

  it('block list/create/delete는 query, optional body, target path를 그대로 전달한다', async () => {
    const listFetchMock = stubJsonFetch({ items: [] });
    const listRequestInput = createRequest('/api/blocks?cursor=c1&limit=20', {
      headers: { Cookie: `auth-token=${AUTH_TOKEN}` },
    });

    await listBlocks(listRequestInput);

    expect(firstFetchInput(listFetchMock)).toBe(
      'http://localhost:4000/api/blocks?cursor=c1&limit=20',
    );
    expect(firstFetchInit(listFetchMock)).toEqual(
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({ Authorization: `Bearer ${AUTH_TOKEN}` }),
      }),
    );

    vi.unstubAllGlobals();
    const fetchMock = stubJsonFetch({ created: true });
    const request = createRequest('/api/blocks/target-1', {
      method: 'POST',
      headers: {
        Cookie: `auth-token=${AUTH_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ note: '다시 매칭하고 싶지 않음' }),
    });

    await createBlock(request, { params: Promise.resolve({ targetUserId: 'target-1' }) });

    expect(firstFetchInput(fetchMock)).toBe('http://localhost:4000/api/blocks/target-1');
    expect(firstFetchInit(fetchMock)).toEqual(
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ note: '다시 매칭하고 싶지 않음' }),
        headers: expect.objectContaining({
          Authorization: `Bearer ${AUTH_TOKEN}`,
          'Content-Type': 'application/json',
        }),
      }),
    );

    vi.unstubAllGlobals();
    const deleteFetchMock = stubJsonFetch({ deleted: true });
    const deleteRequestInput = createRequest('/api/blocks/target-1', {
      method: 'DELETE',
      headers: { Cookie: `auth-token=${AUTH_TOKEN}` },
    });

    await deleteBlock(deleteRequestInput, {
      params: Promise.resolve({ targetUserId: 'target-1' }),
    });

    expect(firstFetchInput(deleteFetchMock)).toBe('http://localhost:4000/api/blocks/target-1');
    expect(firstFetchInit(deleteFetchMock)).toEqual(
      expect.objectContaining({
        method: 'DELETE',
        headers: expect.objectContaining({ Authorization: `Bearer ${AUTH_TOKEN}` }),
      }),
    );
    expect(firstFetchInit(deleteFetchMock)).not.toHaveProperty('body');
  });

  it('report BFF는 내 신고 내역 query와 intake body만 전달하고 operations/decision route를 만들지 않는다', async () => {
    const listFetchMock = stubJsonFetch({
      items: [],
      pageInfo: { hasNextPage: false, nextCursor: null },
    });
    const listRequest = createRequest('/api/reports?limit=10&cursor=c1&ignored=1', {
      headers: { Cookie: `auth-token=${AUTH_TOKEN}` },
    });

    await listReports(listRequest);

    expect(firstFetchInput(listFetchMock)).toBe(
      'http://localhost:4000/api/reports?limit=10&cursor=c1&ignored=1',
    );
    expect(firstFetchInit(listFetchMock)).toEqual(
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({ Authorization: `Bearer ${AUTH_TOKEN}` }),
      }),
    );

    vi.unstubAllGlobals();
    const fetchMock = stubJsonFetch({ received: true });
    const body = {
      targetType: 'PROFILE',
      targetId: 'target-1',
      reason: 'FALSE_PROFILE',
      falseReportDisclaimerAccepted: true,
    };
    const request = createRequest('/api/reports', {
      method: 'POST',
      headers: {
        Cookie: `auth-token=${AUTH_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    await createReport(request);

    expect(firstFetchInput(fetchMock)).toBe('http://localhost:4000/api/reports');
    expect(firstFetchInit(fetchMock)).toEqual(
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify(body),
        headers: expect.objectContaining({ Authorization: `Bearer ${AUTH_TOKEN}` }),
      }),
    );
    expect(existsSync(join(process.cwd(), 'src/app/api/operations/reports'))).toBe(false);
    expect(readdirSync(join(process.cwd(), 'src/app/api/reports/[reportId]'))).toEqual([
      'route.ts',
    ]);
    expect(Object.keys(reportDetailRoute)).toEqual(['GET']);
  });

  it('enforcement BFF는 피신고인 본인용 제재 내역 query만 protected forwarding한다', async () => {
    const fetchMock = stubJsonFetch({
      items: [],
      pageInfo: { hasNextPage: false, nextCursor: null },
    });
    const request = createRequest('/api/enforcements?limit=10&cursor=c1&ignored=1', {
      headers: { Cookie: `auth-token=${AUTH_TOKEN}` },
    });

    await listEnforcements(request);

    expect(firstFetchInput(fetchMock)).toBe(
      'http://localhost:4000/api/enforcements?limit=10&cursor=c1&ignored=1',
    );
    expect(firstFetchInit(fetchMock)).toEqual(
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({ Authorization: `Bearer ${AUTH_TOKEN}` }),
      }),
    );
    expect(existsSync(join(process.cwd(), 'src/app/api/operations/enforcements'))).toBe(false);
    expect(
      readdirSync(join(process.cwd(), 'src/app/api/enforcements/[enforcementNoticeId]')),
    ).toEqual(['route.ts']);
    expect(Object.keys(enforcementDetailRoute)).toEqual(['GET']);
  });

  it.each([
    [
      '신고 상세',
      '/api/reports/r%201%2F2',
      (request: Request) =>
        reportDetailRoute.GET(request as NextRequest, {
          params: Promise.resolve({ reportId: 'r 1/2' }),
        }),
    ],
    [
      '조치 상세',
      '/api/enforcements/e%201%2F2',
      (request: Request) =>
        enforcementDetailRoute.GET(request as NextRequest, {
          params: Promise.resolve({ enforcementNoticeId: 'e 1/2' }),
        }),
    ],
    [
      '시즌별 기록 수',
      '/api/records/summary',
      (request: Request) => getRecordSummary(request as NextRequest),
    ],
  ])(
    '%s BFF는 session과 함께 본인 기록만 묻고, 없거나 남의 것이라는 404를 그대로 넘긴다',
    async (_name, path, read) => {
      const fetchMock = stubJsonFetch({ code: 'NOT_FOUND' }, 404);
      const response = await read(
        createRequest(`${path}?ignored=1`, { headers: { Cookie: `auth-token=${AUTH_TOKEN}` } }),
      );

      expect(firstFetchInput(fetchMock)).toBe(`http://localhost:4000${path}`);
      expect(firstFetchInit(fetchMock)).toEqual(
        expect.objectContaining({
          method: 'GET',
          cache: 'no-store',
          headers: expect.objectContaining({ Authorization: `Bearer ${AUTH_TOKEN}` }),
        }),
      );
      expect(firstFetchInit(fetchMock)).not.toHaveProperty('body');
      expect(response.status).toBe(404);
      await expect(response.json()).resolves.toMatchObject({ code: 'NOT_FOUND' });
    },
  );

  it('support FAQ 목록은 public route라 auth cookie가 있어도 Authorization을 전달하지 않는다', async () => {
    const fetchMock = stubJsonFetch({ items: [] });
    const request = createRequest('/api/support/faq?category=ACCOUNT&surface=LANDING&ignored=1', {
      headers: { Cookie: `auth-token=${AUTH_TOKEN}` },
    });

    await listSupportFaq(request);

    expect(firstFetchInput(fetchMock)).toBe(
      'http://localhost:4000/api/support/faq?category=ACCOUNT',
    );
    expect(firstFetchInit(fetchMock)).toEqual(
      expect.objectContaining({
        method: 'GET',
        headers: expect.not.objectContaining({ Authorization: expect.any(String) }),
      }),
    );

    vi.unstubAllGlobals();
    const invalidFetchMock = stubJsonFetch({ shouldNotForward: true });
    const invalidRequest = createRequest('/api/support/faq?category=UNKNOWN', {
      headers: { Cookie: `auth-token=${AUTH_TOKEN}` },
    });

    const invalidResponse = await listSupportFaq(invalidRequest);

    expect(invalidFetchMock).not.toHaveBeenCalled();
    expect(invalidResponse.status).toBe(400);
    await expect(invalidResponse.json()).resolves.toMatchObject({
      success: false,
      code: 'INVALID_SUPPORT_FAQ_QUERY',
    });
  });

  it('support ticket routes는 protected forwarding으로 query/body/path를 전달한다', async () => {
    const listFetchMock = stubJsonFetch({ items: [] });
    const listRequest = createRequest('/api/support/tickets?status=OPEN&cursor=c1', {
      headers: { Cookie: `auth-token=${AUTH_TOKEN}` },
    });

    await listSupportTickets(listRequest);

    expect(firstFetchInput(listFetchMock)).toBe(
      'http://localhost:4000/api/support/tickets?status=OPEN&cursor=c1',
    );
    expect(firstFetchInit(listFetchMock)).toEqual(
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({ Authorization: `Bearer ${AUTH_TOKEN}` }),
      }),
    );

    vi.unstubAllGlobals();
    const createFetchMock = stubJsonFetch({ ticket: { id: 'ticket-1' } });
    const createTicketRequest = createRequest('/api/support/tickets', {
      method: 'POST',
      headers: {
        Cookie: `auth-token=${AUTH_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ category: 'BUG', subject: '버그', body: '재현됩니다.' }),
    });

    await createSupportTicket(createTicketRequest);

    expect(firstFetchInput(createFetchMock)).toBe('http://localhost:4000/api/support/tickets');
    expect(firstFetchInit(createFetchMock)).toEqual(
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ category: 'BUG', subject: '버그', body: '재현됩니다.' }),
        headers: expect.objectContaining({ Authorization: `Bearer ${AUTH_TOKEN}` }),
      }),
    );

    vi.unstubAllGlobals();
    const detailFetchMock = stubJsonFetch({ ticket: { id: 'ticket-1' } });
    const detailRequest = createRequest('/api/support/tickets/ticket-1', {
      headers: { Cookie: `auth-token=${AUTH_TOKEN}` },
    });

    await getSupportTicket(detailRequest, { params: Promise.resolve({ ticketId: 'ticket-1' }) });

    expect(firstFetchInput(detailFetchMock)).toBe(
      'http://localhost:4000/api/support/tickets/ticket-1',
    );
    expect(firstFetchInit(detailFetchMock)).toEqual(
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({ Authorization: `Bearer ${AUTH_TOKEN}` }),
      }),
    );

    vi.unstubAllGlobals();
    const fetchMock = stubJsonFetch({ message: { id: 'message-1' } });
    const request = createRequest('/api/support/tickets/ticket-1/messages', {
      method: 'POST',
      headers: {
        Cookie: `auth-token=${AUTH_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ body: '추가 문의입니다.' }),
    });

    await appendSupportTicketMessage(request, {
      params: Promise.resolve({ ticketId: 'ticket-1' }),
    });

    expect(firstFetchInput(fetchMock)).toBe(
      'http://localhost:4000/api/support/tickets/ticket-1/messages',
    );
    expect(firstFetchInit(fetchMock)).toEqual(
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ body: '추가 문의입니다.' }),
        headers: expect.objectContaining({ Authorization: `Bearer ${AUTH_TOKEN}` }),
      }),
    );
    expect(existsSync(join(process.cwd(), 'src/app/api/operations/support'))).toBe(false);
  });

  it.each([
    ['켜기', true],
    ['끄기', false],
  ])(
    '메일 답변 %s는 본문과 session을 넘기고, cookie가 없으면 Authorization을 만들지 않으며, 계약과 다른 답은 넘기지 않는다',
    async (_name, emailReplyConsent) => {
      const changed = {
        ticket: {
          id: 'ticket-1',
          category: 'SEASON',
          subject: '문의',
          status: 'OPEN',
          relatedEntityId: null,
          appealCategory: null,
          emailReplyConsent,
          lastMessageAt: '2026-12-20T03:00:00.000Z',
          closedAt: null,
          createdAt: '2026-12-20T03:00:00.000Z',
          updatedAt: '2026-12-20T03:00:00.000Z',
        },
      };
      const send = async (headers: Record<string, string>, answer: unknown = changed) => {
        const fetchMock = stubJsonFetch(answer);
        const response = await changeSupportTicketMail(
          createRequest('/api/support/tickets/ticket-1/email-reply-consent', {
            method: 'PATCH',
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify({ emailReplyConsent }),
          }),
          { params: Promise.resolve({ ticketId: 'ticket-1' }) },
        );
        return { fetchMock, response };
      };

      const { fetchMock: signedIn, response } = await send({ Cookie: `auth-token=${AUTH_TOKEN}` });
      await expect(response.json()).resolves.toEqual(changed);
      expect(firstFetchInput(signedIn)).toBe(
        'http://localhost:4000/api/support/tickets/ticket-1/email-reply-consent',
      );
      expect(firstFetchInit(signedIn)).toEqual(
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ emailReplyConsent }),
          headers: expect.objectContaining({ Authorization: `Bearer ${AUTH_TOKEN}` }),
        }),
      );

      vi.unstubAllGlobals();
      const { fetchMock: signedOut } = await send({});
      expect(firstFetchInit(signedOut)?.headers).not.toHaveProperty('Authorization');

      vi.unstubAllGlobals();
      const { response: unknownAnswer } = await send({}, { ticket: { id: 'ticket-1' } });
      expect(unknownAnswer.status).toBe(502);
      await expect(unknownAnswer.json()).resolves.not.toHaveProperty('ticket');
    },
  );

  it.each([
    ['같은 출처', { Origin: APP_ORIGIN, 'Sec-Fetch-Site': 'same-origin' }, 200],
    ['다른 출처', { Origin: 'https://evil.example' }, 403],
    ['주소가 아닌 Origin: null', { Origin: 'null' }, 403],
    ['같은 Origin이라도 cross-site', { Origin: APP_ORIGIN, 'Sec-Fetch-Site': 'cross-site' }, 403],
    ['Origin 없이 다른 출처의 Referer', { Referer: 'https://evil.example/page' }, 403],
  ])(
    '메일 답변 켜기·끄기는 우리 화면의 요청만 회원 session으로 넘긴다: %s',
    async (_name, headers, status) => {
      const fetchMock = stubJsonFetch({ ticket: { id: 'ticket-1' } });
      const response = await changeSupportTicketMail(
        createRequest('/api/support/tickets/ticket-1/email-reply-consent', {
          method: 'PATCH',
          headers: {
            ...headers,
            Cookie: `auth-token=${AUTH_TOKEN}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ emailReplyConsent: true }),
        }),
        { params: Promise.resolve({ ticketId: 'ticket-1' }) },
      );

      if (status === 403) {
        expect(response.status).toBe(403);
        await expect(response.json()).resolves.toEqual({
          success: false,
          code: 'FORBIDDEN_ORIGIN',
        });
        expect(fetchMock).not.toHaveBeenCalled();
      } else {
        expect(firstFetchInput(fetchMock)).toBe(
          'http://localhost:4000/api/support/tickets/ticket-1/email-reply-consent',
        );
      }
    },
  );

  it('대상을 열어 본 읽음은 본문 그대로 회원 session으로 넘긴다', async () => {
    const fetchMock = stubJsonFetch({ updatedCount: 1, readAt: '2026-12-28T00:00:00.000Z' });
    const body = JSON.stringify({
      target: { type: 'REPORT', id: 'report-1' },
      through: '2026-12-28T00:00:00.000Z',
    });
    await markNotificationTargetRead(
      createRequest('/api/notifications/read-target', {
        method: 'POST',
        headers: { Cookie: `auth-token=${AUTH_TOKEN}`, 'Content-Type': 'application/json' },
        body,
      }),
    );

    expect(firstFetchInput(fetchMock)).toBe('http://localhost:4000/api/notifications/read-target');
    expect(firstFetchInit(fetchMock)).toEqual(
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: `Bearer ${AUTH_TOKEN}` }),
        body,
      }),
    );
  });

  it('notification routes는 protected forwarding으로 list/unread/read-all/single-read를 전달한다', async () => {
    const listFetchMock = stubJsonFetch({ items: [] });
    const listRequest = createRequest('/api/notifications?limit=30&cursor=c1', {
      headers: { Cookie: `auth-token=${AUTH_TOKEN}` },
    });

    await listNotifications(listRequest);

    expect(firstFetchInput(listFetchMock)).toBe(
      'http://localhost:4000/api/notifications?limit=30&cursor=c1',
    );
    expect(firstFetchInit(listFetchMock)).toEqual(
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({ Authorization: `Bearer ${AUTH_TOKEN}` }),
      }),
    );

    vi.unstubAllGlobals();
    const unreadFetchMock = stubJsonFetch({ unreadCount: 2 });
    const unreadRequest = createRequest('/api/notifications/unread-count', {
      headers: { Cookie: `auth-token=${AUTH_TOKEN}` },
    });

    await getNotificationUnreadCount(unreadRequest);

    expect(firstFetchInput(unreadFetchMock)).toBe(
      'http://localhost:4000/api/notifications/unread-count',
    );
    expect(firstFetchInit(unreadFetchMock)).toEqual(
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({ Authorization: `Bearer ${AUTH_TOKEN}` }),
      }),
    );

    vi.unstubAllGlobals();
    const readAllFetchMock = stubJsonFetch({
      updatedCount: 2,
      readAt: '2026-06-08T00:00:00.000Z',
    });
    const readAllRequest = createRequest('/api/notifications/read-all', {
      method: 'POST',
      headers: { Cookie: `auth-token=${AUTH_TOKEN}` },
    });

    await markAllNotificationsRead(readAllRequest);

    expect(firstFetchInput(readAllFetchMock)).toBe(
      'http://localhost:4000/api/notifications/read-all',
    );
    expect(firstFetchInit(readAllFetchMock)).toEqual(
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: `Bearer ${AUTH_TOKEN}` }),
      }),
    );

    vi.unstubAllGlobals();
    const singleReadFetchMock = stubJsonFetch({ notification: { id: 'notification-1' } });
    const singleReadRequest = createRequest('/api/notifications/notification-1/read', {
      method: 'POST',
      headers: { Cookie: `auth-token=${AUTH_TOKEN}` },
    });

    await markNotificationRead(singleReadRequest, {
      params: Promise.resolve({ notificationId: 'notification-1' }),
    });

    expect(firstFetchInput(singleReadFetchMock)).toBe(
      'http://localhost:4000/api/notifications/notification-1/read',
    );
    expect(firstFetchInit(singleReadFetchMock)).toEqual(
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: `Bearer ${AUTH_TOKEN}` }),
      }),
    );
  });
});
