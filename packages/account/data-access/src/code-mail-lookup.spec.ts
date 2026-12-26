import { describe, expect, it, vi } from 'vitest';
import {
  CODE_MAIL_PURPOSES,
  CODE_MAIL_REQUEST_LIMIT,
  CODE_MAIL_REQUEST_PERIOD_MS,
  readCodeMail,
  type CodeMailClient,
} from './code-mail-lookup.js';
import {
  CODE_REQUEST_BACKSTOP_WINDOW_SECONDS,
  defaultCodeRequestBackstopLimit,
} from './code-request-limits.js';

const NOW = new Date('2026-12-23T03:00:00.000Z');
const SUBJECT = 'v1:subject';
const LIMITS = { windowSeconds: 600, limit: 5 };
const ago = (seconds: number) => new Date(NOW.getTime() - seconds * 1_000);

interface Rows {
  readonly requests?: { purpose: string; createdAt: Date }[];
  readonly codes?: { id: string; purpose: string; issuedAt: Date }[];
  readonly mails?: object[];
  readonly counts?: Record<string, { requestCount: number | null; oldestRequestAt: Date | null }>;
}

function client({ requests = [], codes = [], mails = [], counts = {} }: Rows) {
  const requestLog = vi.fn(() => Promise.resolve(requests));
  const code = vi.fn(() => Promise.resolve(codes));
  const mail = vi.fn(() => Promise.resolve(mails));
  const windows: unknown[][] = [];
  const tx = {
    verificationCodeRequestLog: { findMany: requestLog },
    verificationCode: { findMany: code },
    authMailOutboxEvent: { findMany: mail },
    $queryRawTyped: vi.fn((query: { values: unknown[] }) => {
      windows.push(query.values);
      const row = counts[String(query.values[1])];
      return Promise.resolve([row ?? { requestCount: 0, oldestRequestAt: null }]);
    }),
  } as unknown as CodeMailClient;
  return { tx, requestLog, code, mail, windows };
}

describe('code mail lookup', () => {
  it('joins a request to the mail of the code written at the same time for the same purpose', async () => {
    const at = ago(30);
    const { tx, mail } = client({
      requests: [
        { purpose: 'SIGNUP', createdAt: at },
        { purpose: 'FIND_EMAIL', createdAt: at },
      ],
      codes: [{ id: 'code-1', purpose: 'SIGNUP', issuedAt: at }],
      mails: [
        {
          verificationCodeId: 'code-1',
          status: 'FAILED',
          attemptCount: 3,
          providerErrorCategory: 'THROTTLED',
          completedAt: NOW,
        },
      ],
    });
    const { requests } = await readCodeMail(tx, SUBJECT, LIMITS, NOW);
    expect(requests).toEqual({
      truncated: false,
      items: [
        {
          purpose: 'SIGNUP',
          requestedAt: at,
          mail: {
            status: 'FAILED',
            attemptCount: 3,
            failureCategory: 'THROTTLED',
            completedAt: NOW,
          },
        },
        // No code was made for it: there was no one to mail.
        { purpose: 'FIND_EMAIL', requestedAt: at, mail: null },
      ],
    });
    expect(mail).toHaveBeenCalledWith(
      expect.objectContaining({ where: { verificationCodeId: { in: ['code-1'] } } }),
    );
  });

  it('gives two requests for the same purpose the result of their own mail', async () => {
    const [later, earlier] = [ago(30), ago(300)];
    const sent = (verificationCodeId: string, status: string) => ({
      verificationCodeId,
      status,
      attemptCount: 1,
      providerErrorCategory: null,
      completedAt: null,
    });
    const { tx } = client({
      requests: [
        { purpose: 'SIGNUP', createdAt: later },
        { purpose: 'SIGNUP', createdAt: earlier },
      ],
      codes: [
        { id: 'code-later', purpose: 'SIGNUP', issuedAt: later },
        { id: 'code-earlier', purpose: 'SIGNUP', issuedAt: earlier },
      ],
      mails: [sent('code-earlier', 'SENT'), sent('code-later', 'PENDING')],
    });
    const { requests } = await readCodeMail(tx, SUBJECT, LIMITS, NOW);
    expect(requests.items.map(({ requestedAt, mail }) => [requestedAt, mail?.status])).toEqual([
      [later, 'PENDING'],
      [earlier, 'SENT'],
    ]);
  });

  it('reads the last seven days of one address and says when older requests are left out', async () => {
    const requests = Array.from({ length: CODE_MAIL_REQUEST_LIMIT + 1 }, (_, index) => ({
      purpose: 'SIGNUP',
      createdAt: ago(index),
    }));
    const { tx, requestLog } = client({ requests });
    const found = await readCodeMail(tx, SUBJECT, LIMITS, NOW);
    expect(found.requests.items).toHaveLength(CODE_MAIL_REQUEST_LIMIT);
    expect(found.requests.truncated).toBe(true);
    expect(requestLog).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          subjectKey: SUBJECT,
          createdAt: { gte: new Date(NOW.getTime() - CODE_MAIL_REQUEST_PERIOD_MS) },
        },
        take: CODE_MAIL_REQUEST_LIMIT + 1,
      }),
    );
  });

  it('answers one limit for each purpose, with the wait only when the limit is reached', async () => {
    const { tx, windows } = client({
      counts: {
        SIGNUP: { requestCount: 5, oldestRequestAt: ago(500) },
        RESET_PASSWORD: { requestCount: 4, oldestRequestAt: ago(500) },
        // The oldest request leaves the window at this very moment.
        FIND_EMAIL: { requestCount: 5, oldestRequestAt: ago(600) },
      },
    });
    const { limits } = await readCodeMail(tx, SUBJECT, LIMITS, NOW);
    const line = (purpose: string, requestCount: number, retryAfterSeconds: number | null) => ({
      purpose,
      windowSeconds: 600,
      requestCount,
      limit: 5,
      retryAfterSeconds,
    });
    expect(limits).toEqual([
      line('SIGNUP', 5, 100),
      line('RESET_PASSWORD', 4, null),
      line('CHANGE_PASSWORD', 0, null),
      line('RECOVERY_EMAIL', 0, null),
      line('FIND_EMAIL', 5, null),
    ]);
    expect(windows).toEqual(CODE_MAIL_PURPOSES.map((purpose) => [SUBJECT, purpose, 600]));
  });
});

describe('code request limits', () => {
  it('keeps the window and the two limits the user API has always used', () => {
    expect(CODE_REQUEST_BACKSTOP_WINDOW_SECONDS).toBe(600);
    expect(defaultCodeRequestBackstopLimit(true)).toBe(5);
    expect(defaultCodeRequestBackstopLimit(false)).toBe(20);
  });
});
