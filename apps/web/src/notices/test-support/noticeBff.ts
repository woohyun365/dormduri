import type { GlobalNoticePreview } from '@repo/shared/notices';
import { vi } from 'vitest';

type Reply = { readonly status?: number; readonly body?: unknown; readonly at?: string };
type Next = Reply | 'offline' | Promise<Reply>;

export const notice = (
  id: string,
  over: Partial<GlobalNoticePreview> = {},
): GlobalNoticePreview => ({
  id,
  title: `공지 ${id}`,
  summary: `공지 ${id} 요약`,
  severity: 'WARNING',
  publishedAt: '2026-12-20T00:00:00.000Z',
  expiresAt: null,
  maintenanceStartsAt: null,
  maintenanceEndsAt: null,
  createdAt: '2026-12-20T00:00:00.000Z',
  updatedAt: '2026-12-20T00:00:00.000Z',
  ...over,
});

/** The band's answer; `at` is the service's clock (the answer's Date header). */
export const bundle = (items: readonly GlobalNoticePreview[], at?: string): Reply => ({
  body: { items },
  at,
});
/** The notice with its text, as its page and the window read it. */
export const noticeText = (id: string, body = `공지 ${id} 본문`): Reply => ({
  body: { notice: { ...notice(id), body } },
});
export const closedRecord = (...noticeIds: string[]): Reply => ({ body: { noticeIds } });
export const signedOut: Reply = { status: 401, body: { code: 'AUTH_SESSION_INVALID' } };

const BANNER = 'GET /api/notices/banner';
const CLOSED = 'GET /api/notices/dismissals';
const CLOSE = 'POST /api/notices/dismissals';
const SESSION = 'POST /api/auth/session/resolve';
const TEXT = /^GET \/api\/notices\/(?!banner$|dismissals$)([^/?]+)$/u;

/**
 * The BFF for the band and the window. Each call takes the next reply of its list and the last one again once the list
 * is over. A notice without replies of its own in `texts` answers with its text. A call whose signal is aborted rejects, as the browser's does.
 */
export function stubNotices(replies: {
  banner?: Next[];
  closed?: Next[];
  close?: Next[];
  texts?: Record<string, Next[]>;
  session?: Next[];
  others?: Record<string, Next[]>;
}) {
  const lists: Record<string, Next[]> = {
    ...replies.others,
    [BANNER]: replies.banner ?? [bundle([])],
    [CLOSED]: replies.closed ?? [closedRecord()],
    [CLOSE]: replies.close ?? [{ status: 204 }],
    [SESSION]: replies.session ?? [{ body: { status: 'unauthenticated' } }],
  };
  const calls: { call: string; body?: unknown; signal?: AbortSignal | null }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init: RequestInit = {}) => {
      const call = `${init.method ?? 'GET'} ${path}`;
      const body = typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
      calls.push({ call, body, signal: init.signal });
      const textOf = TEXT.exec(call)?.[1];
      const list =
        lists[call] ?? (textOf ? (replies.texts?.[textOf] ?? [noticeText(textOf)]) : undefined);
      const next = list && (list.length > 1 ? list.shift() : list[0]);
      if (!next) throw new Error(`no reply for ${call}`);
      if (next === 'offline') throw new TypeError('offline');
      const aborted = new Promise<never>((_, reject) => {
        const stop = () => reject(new DOMException('aborted', 'AbortError'));
        if (init.signal?.aborted) stop();
        init.signal?.addEventListener('abort', stop);
      });
      const { status = 200, body: answer, at } = await Promise.race([next, aborted]);
      return new Response(status === 204 ? null : JSON.stringify(answer), {
        status,
        headers: { 'Content-Type': 'application/json', ...(at ? { Date: at } : {}) },
      });
    }),
  );
  const count = (call: string) => calls.filter((made) => made.call === call).length;
  return {
    calls,
    banners: () => count(BANNER),
    records: () => count(CLOSED),
    closes: () => calls.filter(({ call }) => call === CLOSE).map(({ body }) => body),
    /** The notices whose text was read, in order. */
    texts: () => calls.flatMap(({ call }) => TEXT.exec(call)?.[1] ?? []),
    sessions: () => count(SESSION),
    signalOf: (call: 'closed' | 'close' | 'text') =>
      calls.findLast((made) =>
        call === 'text' ? TEXT.test(made.call) : made.call === (call === 'closed' ? CLOSED : CLOSE),
      )?.signal,
  };
}

export function later<T>() {
  let answer: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => {
    answer = resolve;
  });
  return { promise, answer };
}
