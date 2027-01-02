import type { EnforcementNotice, ReportListItem } from '@repo/safety-contract';
import { vi } from 'vitest';
import { makeCurrentUser } from './current-user';

// The BFF a member's pages read, for a test that opens any of them: every path answers, and one path at a time can be
// held back or answer something else.

const at = '2026-12-20T03:00:00.000Z';
const none = { hasNextPage: false, nextCursor: null };
export const list = (items: readonly unknown[]) => ({ items, pageInfo: none });

export const signedIn = (id = 'user-1') => ({
  status: 'authenticated',
  user: makeCurrentUser({ user: { id } }).user,
});

const ticket = (id: string, appealCategory: string | null = null) => ({
  id,
  category: appealCategory ? 'APPEAL' : 'ACCOUNT',
  subject: `문의 ${id}`,
  status: 'WAITING_USER',
  relatedEntityId: appealCategory ? 'r1' : null,
  appealCategory,
  emailReplyConsent: false,
  lastMessageAt: at,
  closedAt: null,
  createdAt: at,
  updatedAt: at,
});
const message = (body: string) => ({
  id: 'm1',
  ticketId: 't1',
  senderType: 'USER',
  createdAt: at,
  body,
});
const notice = (id: string) => ({
  id,
  title: `공지 ${id}`,
  summary: '공지 요약',
  severity: 'INFO',
  publishedAt: at,
  expiresAt: null,
  maintenanceStartsAt: null,
  maintenanceEndsAt: null,
  createdAt: at,
  updatedAt: at,
});
const report = {
  id: 'r1',
  targetType: 'PROFILE',
  targetNickname: '프로필 r1',
  targetWithdrawn: false,
  reason: 'OTHER',
  receivedAt: at,
  status: 'RESOLVED',
  reviewStartedAt: null,
  closedAt: at,
  outcome: 'NO_ACTION',
} satisfies ReportListItem;
const measure = {
  id: 'sanction.e1',
  actionType: 'WARNING',
  reasonCategory: 'OTHER',
  status: 'ENDED',
  seasonLabel: '이번 시즌',
  scope: 'RECORD_ONLY',
  policyBasis: 'SERVICE_RULE_VIOLATION',
  effectiveFrom: at,
  effectiveUntil: null,
  createdAt: at,
} satisfies EnforcementNotice;
const notification = {
  id: 'n1',
  kind: 'SUPPORT_TICKET_REPLIED',
  target: { type: 'SUPPORT_TICKET', id: 't1' },
  payload: { status: 'WAITING_USER', occurredAt: at },
  sender: { type: 'OPERATOR', displayName: '돔두리 운영팀' },
  subject: '문의 t1',
  readAt: null,
  createdAt: at,
};

/** What each path answers, by method and path without its query; `query` tells the halves of a list apart. */
const answers: Record<string, (query: URLSearchParams) => unknown> = {
  'POST /api/auth/session/resolve': () => signedIn(),
  'GET /api/users/me': () => makeCurrentUser(),
  'GET /api/users/me/profile-basics': () => ({ campusBlock: null, genderBlock: null }),
  'GET /api/auth/recovery-email': () => ({ status: 'REGISTERED', email: 'me@example.com' }),
  'GET /api/auth/sessions': () => ({
    sessions: [
      {
        id: 'this',
        clientKind: 'WEB',
        deviceName: 'Chrome · macOS',
        createdAt: at,
        lastUsedAt: at,
        current: true,
      },
    ],
  }),
  'GET /api/auth/delete-account': () => ({ takesNote: true }),
  'GET /api/support/faq': () => ({
    items: [{ id: 'q1', category: 'ACCOUNT', question: '질문 q1', answer: '답변' }],
  }),
  'GET /api/support/tickets': (query) =>
    list(query.get('group') === 'CLOSED' ? [] : [ticket('t1')]),
  'GET /api/support/tickets/t1': () => ({
    ticket: ticket('t1'),
    messages: [message('처음 글')],
  }),
  'GET /api/support/tickets/appeal': () => ({
    ticket: ticket('appeal', 'REPORT_RESULT'),
    messages: [message('이의 글')],
  }),
  'GET /api/notices': () => list([notice('a')]),
  'GET /api/notices/a': () => ({ notice: { ...notice('a'), body: '본문' } }),
  'GET /api/notices/banner': () => ({ items: [] }),
  'GET /api/notifications': () => list([notification]),
  'GET /api/notifications/unread-count': () => ({ unreadCount: 2 }),
  'GET /api/blocks': () => ({
    items: [
      {
        id: 'b1',
        blockedUserId: 'u1',
        blockedAt: at,
        note: null,
        visibility: 'VISIBLE',
        displayName: '막은 회원',
      },
    ],
    pageInfo: none,
    emptyState: null,
    serverTime: at,
  }),
  'GET /api/records/summary': () => ({
    seasons: [{ seasonId: 's2', seasonLabel: '이번 시즌', reportCount: 1, enforcementCount: 1 }],
    outsideSeason: { reportCount: 0, enforcementCount: 0 },
  }),
  'GET /api/records/years': () => ({ years: [2026] }),
  'GET /api/reports': (query) => list(query.get('progress') === 'RESOLVED' ? [report] : []),
  'GET /api/enforcements': (query) => list(query.get('status') === 'ENDED' ? [measure] : []),
  'GET /api/reports/r1': () => ({
    report: {
      ...report,
      submission: {
        detail: '설명',
        optionalActionResult: null,
        seasonId: null,
        seasonLabel: null,
      },
      appeal: null,
    },
  }),
  'GET /api/enforcements/sanction.e1': () => ({ notice: { ...measure, appeal: null } }),
  'GET /api/legal/consents/pending': () => ({ pending: [] }),
};

type Reply = { readonly status: number; readonly body: unknown } | 'offline';
type Answer = Reply | Promise<Reply>;

/** What a path answers unless a test says otherwise. */
export const usual = (call: string, query = new URLSearchParams()) => answers[call]?.(query);

/** Like the browser's own fetch: a request that is cut ends then. */
const cutBy = (signal: AbortSignal | null | undefined) =>
  new Promise<never>((_, reject) => {
    signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
  });

/** Answers every call of a member's pages. `instead` gives a call its own answer from then on; `calls` are those made. */
export function memberBff() {
  const calls: string[] = [];
  const own = new Map<string, (query: URLSearchParams) => Answer>();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      const { pathname, searchParams } = new URL(input, 'http://bff');
      const call = `${init.method ?? 'GET'} ${pathname}`;
      calls.push(call);
      const usual = answers[call];
      const given = own.get(call);
      const reply: Reply = given
        ? await Promise.race([given(searchParams), cutBy(init.signal)])
        : usual
          ? { status: 200, body: usual(searchParams) }
          : { status: 503, body: {} };
      if (init.signal?.aborted) throw new DOMException('aborted', 'AbortError');
      if (reply === 'offline') throw new TypeError('offline');
      return new Response(JSON.stringify(reply.body), {
        status: reply.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  return {
    calls,
    instead: (call: string, reply: (query: URLSearchParams) => Answer) => void own.set(call, reply),
    /** The call waits until the answer is called, with what it answers. */
    hold(call: string) {
      const { promise, resolve } = Promise.withResolvers<Reply>();
      own.set(call, () => promise);
      return (reply?: Reply) =>
        resolve(reply ?? { status: 200, body: answers[call]?.(new URLSearchParams()) ?? {} });
    },
    /** The list the call answers has one more row, on top. */
    grow: (call: string) =>
      void own.set(call, (query) => {
        const body = answers[call]?.(query) as { items: readonly object[] };
        const [first] = body.items;
        const items = first ? [{ ...first, id: 'new' }, ...body.items] : [];
        return { status: 200, body: { ...body, items } };
      }),
    usual: (call: string) => void own.delete(call),
  };
}
