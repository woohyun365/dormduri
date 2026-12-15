import { readFileSync, statSync } from 'node:fs';
import { expect } from '@playwright/test';

/**
 * Reads the mails the user API's stub sender writes to its output (apps/api/src/auth/adapters/email/
 * stub-email-sender.service.ts), which the global setup copies to a run file. The log redaction hides the address, so a
 * journey marks the file before the request that sends a mail and reads the first line of that kind after the mark
 * (workers 1: no other journey writes between).
 */
export type StubMailKind = 'signup' | 'reset' | 'change-password' | 'password-changed';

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

/** The code of the first mail of this kind after the mark; fails when none comes in time. */
export async function stubMailCode(kind: Exclude<StubMailKind, 'password-changed'>, mark: number) {
  let code: string | undefined;
  await expect
    .poll(() => (code = firstAfter(kind, mark)?.[1]), {
      message: `a ${kind} mail after the request`,
      timeout: 15_000,
    })
    .toBeTruthy();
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
