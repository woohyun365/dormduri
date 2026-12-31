import { CODE_MAIL_REQUEST_DAYS } from '@repo/account-contract';
import type { Prisma } from '@repo/database/client';
import {
  VerificationCodePurpose,
  type AuthMailOutboxStatus,
  type VerificationCodePurpose as CodeMailPurpose,
} from '@repo/database/enums';
import { getVerificationBackstopRetryAfterSeconds } from '@repo/database/sql';
import { newestFirst, type NewestFirst } from './newest-first.js';

export const CODE_MAIL_REQUEST_PERIOD_MS = CODE_MAIL_REQUEST_DAYS * 24 * 60 * 60 * 1_000;
export const CODE_MAIL_REQUEST_LIMIT = 100;
export const CODE_MAIL_PURPOSES: readonly CodeMailPurpose[] =
  Object.values(VerificationCodePurpose);

export type CodeMailClient = Pick<
  Prisma.TransactionClient,
  'verificationCodeRequestLog' | 'verificationCode' | 'authMailOutboxEvent' | '$queryRawTyped'
>;

/** The limit of the user API on the requests of one address for one purpose. */
export interface CodeRequestLimit {
  readonly windowSeconds: number;
  readonly limit: number;
}

export interface CodeMailDelivery {
  readonly status: AuthMailOutboxStatus;
  readonly attemptCount: number;
  readonly failureCategory: string | null;
  readonly completedAt: Date | null;
}

export interface CodeMailRequest {
  readonly purpose: CodeMailPurpose;
  readonly requestedAt: Date;
  /**
   * null when the request has no code row: it had no one to mail, or the code was deleted later (removing a recovery
   * email or withdrawing deletes the recovery codes the member asked for at any address, and keeps this request).
   */
  readonly mail: CodeMailDelivery | null;
}

export interface CodeMailLimit extends CodeRequestLimit {
  readonly purpose: CodeMailPurpose;
  readonly requestCount: number;
  /** null while another request is allowed. */
  readonly retryAfterSeconds: number | null;
}

export interface CodeMail {
  readonly requests: NewestFirst<CodeMailRequest>;
  /** One for each purpose, in the order of the enum. */
  readonly limits: readonly CodeMailLimit[];
}

/**
 * The code requests of one address in the last seven days, with what became of each mail, and how close each purpose is
 * to its limit. `subjectKey` is the stored HMAC of the address, so an address of no member is found too. The code, the
 * mail body and the request IP are not read. A request the limit refused leaves no row: only `limits` shows it. `now` is
 * the database clock of the transaction.
 */
export async function readCodeMail(
  tx: CodeMailClient,
  subjectKey: string,
  requestLimit: CodeRequestLimit,
  now: Date,
): Promise<CodeMail> {
  const rows = await tx.verificationCodeRequestLog.findMany({
    where: {
      subjectKey,
      createdAt: { gte: new Date(now.getTime() - CODE_MAIL_REQUEST_PERIOD_MS) },
    },
    orderBy: [{ createdAt: 'desc' }, { purpose: 'asc' }],
    take: CODE_MAIL_REQUEST_LIMIT + 1,
    select: { purpose: true, createdAt: true },
  });
  const requests = newestFirst(rows, CODE_MAIL_REQUEST_LIMIT);
  const mails = await readMails(tx, subjectKey, requests.items);
  const limits: CodeMailLimit[] = [];
  for (const purpose of CODE_MAIL_PURPOSES) {
    limits.push(await readLimit(tx, subjectKey, purpose, requestLimit, now));
  }
  return {
    requests: {
      truncated: requests.truncated,
      items: requests.items.map(({ purpose, createdAt }) => ({
        purpose,
        requestedAt: createdAt,
        mail: mails.get(requestKey(purpose, createdAt)) ?? null,
      })),
    },
    limits,
  };
}

/** The user API writes a request, its code and its mail in one transaction and gives the first two the same time. */
async function readMails(
  tx: Pick<CodeMailClient, 'verificationCode' | 'authMailOutboxEvent'>,
  subjectKey: string,
  requests: readonly { readonly purpose: CodeMailPurpose; readonly createdAt: Date }[],
): Promise<ReadonlyMap<string, CodeMailDelivery>> {
  const oldest = requests.at(-1);
  if (!oldest) return new Map();
  const codes = await tx.verificationCode.findMany({
    where: { subjectKey, issuedAt: { gte: oldest.createdAt } },
    select: { id: true, purpose: true, issuedAt: true },
  });
  const requestOfCode = new Map(
    codes.map(({ id, purpose, issuedAt }) => [id, requestKey(purpose, issuedAt)]),
  );
  const mails = await tx.authMailOutboxEvent.findMany({
    where: { verificationCodeId: { in: [...requestOfCode.keys()] } },
    orderBy: { createdAt: 'asc' },
    select: {
      verificationCodeId: true,
      status: true,
      attemptCount: true,
      providerErrorCategory: true,
      completedAt: true,
    },
  });
  return new Map(
    mails.flatMap(({ verificationCodeId, providerErrorCategory, ...mail }) => {
      const request = requestOfCode.get(verificationCodeId ?? '');
      return request
        ? [[request, { ...mail, failureCategory: providerErrorCategory }] as const]
        : [];
    }),
  );
}

/** Counts as the user API does before it takes a request (auth-verification-request.repository.ts). */
async function readLimit(
  tx: Pick<CodeMailClient, '$queryRawTyped'>,
  subjectKey: string,
  purpose: CodeMailPurpose,
  { windowSeconds, limit }: CodeRequestLimit,
  now: Date,
): Promise<CodeMailLimit> {
  const [recent] = await tx.$queryRawTyped(
    getVerificationBackstopRetryAfterSeconds(subjectKey, purpose, windowSeconds),
  );
  const requestCount = recent?.requestCount ?? 0;
  const oldest = recent?.oldestRequestAt ?? null;
  const wait =
    requestCount < limit || oldest === null
      ? 0
      : Math.ceil((oldest.getTime() + windowSeconds * 1_000 - now.getTime()) / 1_000);
  return {
    purpose,
    windowSeconds,
    requestCount,
    limit,
    retryAfterSeconds: wait > 0 ? wait : null,
  };
}

function requestKey(purpose: CodeMailPurpose, at: Date): string {
  return `${purpose}:${at.getTime()}`;
}
