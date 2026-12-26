import { readFileSync, statSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { expect, test } from '@playwright/test';
import { runAuthE2eSql } from './auth-accounts';

/**
 * Reads the mails the user API's stub sender writes to its output (apps/api/src/user/auth/adapters/email/
 * stub-email-sender.service.ts), which the global setup copies to a run file. The log redaction hides the address, so a
 * journey marks the file before the request that sends a mail and reads the first line of that kind after the mark
 * (workers 1: no other journey writes between).
 */
export type StubMailKind = 'signup' | 'reset' | 'change-password' | 'password-changed';
type StubCodeKind = Exclude<StubMailKind, 'password-changed'>;

const LINE: Record<StubMailKind, RegExp> = {
  signup: /\[stub\] signup verification .*?code=(\S+)/u,
  reset: /\[stub\] reset verification .*?code=(\S+)/u,
  'change-password': /\[stub\] change password verification .*?code=(\S+)/u,
  'password-changed': /\[stub\] password changed /u,
};

function logPath(): string {
  const path = process.env.AUTH_E2E_STUB_MAIL_LOG;
  if (!path) throw new Error('AUTH_E2E_STUB_MAIL_LOG is set by the e2e global setup');
  return path;
}

/** Where the next mail line will start. */
export function markStubMail(): number {
  return statSync(logPath()).size;
}

function firstAfter(kind: StubMailKind, mark: number): RegExpMatchArray | null {
  const text = readFileSync(logPath()).subarray(mark).toString('utf8');
  return text.match(LINE[kind]);
}

/** The delivery state of the run's newest code mail (workers 1: the one the journey just asked for). */
function newestCodeMailStatus(): string {
  return runAuthE2eSql(
    `
      import pg from 'pg';
      const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
      await client.connect();
      const { rows } = await client.query(
        'SELECT status FROM "AuthMailOutboxEvent" WHERE "verificationCodeId" IS NOT NULL ORDER BY "createdAt" DESC, id DESC LIMIT 1',
      );
      await client.end();
      process.stdout.write(rows[0]?.status ?? 'NONE');
    `,
    {},
  );
}

/**
 * The code of the first mail of this kind after the mark; fails when none comes in time.
 *
 * The stub writes its line while the mail dispatcher sends the mail, and the dispatcher makes the code the one that
 * passes (and ends the code asked for before it) only afterwards, in the transaction that records the mail as accepted
 * (apps/api/src/user/auth/mail/auth-mail-dispatcher.service.ts). A code typed as soon as the line came could reach the API
 * before that commit, when the earlier code still passed and this one did not, so the code is handed over once its mail
 * is recorded as accepted: the moment a member could read it.
 */
export async function stubMailCode(kind: StubCodeKind, mark: number) {
  let code: string | undefined;
  await expect
    .poll(() => (code = firstAfter(kind, mark)?.[1]), {
      message: `a ${kind} mail after the request`,
      timeout: 15_000,
    })
    .toBeTruthy();
  await expect
    .poll(newestCodeMailStatus, {
      message: `the ${kind} mail recorded as accepted`,
      timeout: 15_000,
    })
    .toBe('ACCEPTED');
  return code!;
}

/** Fails unless a mail of this kind comes after the mark in time. */
export async function expectStubMail(kind: StubMailKind, mark: number) {
  await expect
    .poll(() => firstAfter(kind, mark) !== null, {
      message: `a ${kind} mail after the request`,
      timeout: 15_000,
    })
    .toBe(true);
}

// The code checks one address may make in a minute: `@Throttle` on the three code check handlers of
// apps/api/src/user/auth/auth.controller.ts.
const CODE_CHECK_LIMIT = 5;
const CODE_CHECK_WINDOW_MS = 60_000;
// A log line is written when the answer goes out, after the API counted the request, so its time is no earlier.
const CODE_CHECK_WINDOW_MARGIN_MS = 1_000;
const CODE_CHECK_ROUTE: Record<StubCodeKind, string> = {
  signup: '/auth/verify-email-code',
  reset: '/auth/verify-reset-code',
  'change-password': '/auth/verify-change-password-code',
};

function recentCodeChecks(kind: StubCodeKind, now: number): number[] {
  const route = `"route":"${CODE_CHECK_ROUTE[kind]}"`;
  return readFileSync(logPath(), 'utf8')
    .split('\n')
    .filter((line) => line.includes(route))
    .map((line) => Date.parse(/"ts":"([^"]+)"/u.exec(line)?.[1] ?? ''))
    .filter(
      (at) => Number.isFinite(at) && now - at < CODE_CHECK_WINDOW_MS + CODE_CHECK_WINDOW_MARGIN_MS,
    );
}

/**
 * Waits before a journey checks a code until the API's minute has room for one more check of that kind. Every request of
 * the run comes from one address (the user Web), and the desktop and mobile projects run the same journeys: the whole
 * suite spreads their checks over more than a minute, a run of the signup spec alone makes six in less. The API output
 * has a line for each answered request; the window counts those of the same route, and the test's time grows by the wait.
 */
export async function waitForCodeCheckRoom(kind: StubCodeKind) {
  for (;;) {
    const now = Date.now();
    const recent = recentCodeChecks(kind, now);
    if (recent.length < CODE_CHECK_LIMIT) return;
    const wait = Math.min(...recent) + CODE_CHECK_WINDOW_MS + CODE_CHECK_WINDOW_MARGIN_MS - now;
    test.info().setTimeout(test.info().timeout + wait);
    console.log(
      `[stub-mail] ${kind} code checks: ${recent.length} in the last minute, waiting ${wait} ms`,
    );
    await sleep(wait);
  }
}
