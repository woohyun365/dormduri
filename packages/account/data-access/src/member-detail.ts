import { MEMBER_AUTH_EVENT_DAYS } from '@repo/account-contract';
import type { Prisma } from '@repo/database/client';
import type {
  AcademicIdentityChangeActorType,
  AcademicIdentityChangeSource,
  AccountChangeActorType,
  AccountChangeEventType,
  AuthSecurityEventSeverity,
  AuthSecurityEventType,
  DisplayIdentityNicknameChangeActorType,
  DisplayIdentityNicknameChangeReason,
  DisplayIdentityNicknameChangeSource,
  UserAccountKind,
  UserAccountStatus,
} from '@repo/database/enums';
import { newestFirst, type NewestFirst } from './newest-first.js';

export const AUTH_EVENT_PERIOD_MS = MEMBER_AUTH_EVENT_DAYS * 24 * 60 * 60 * 1_000;
export const AUTH_EVENT_LIMIT = 100;
export const MEMBER_CHANGE_LIMIT = 50;

/** Events that carry the hash of the member's own login email next to the member id. */
const LOGIN_EMAIL_EVENT_TYPES = [
  'ACCOUNT_SIGNUP_SUCCEEDED',
  'LOGIN_SUCCESS',
] as const satisfies readonly AuthSecurityEventType[];

export type MemberDetailClient = Pick<
  Prisma.TransactionClient,
  | 'userAccount'
  | 'loginAttempt'
  | 'authSecurityEvent'
  | 'accountChangeEvent'
  | 'userDisplayIdentityNicknameChangeEvent'
  | 'userAcademicIdentityChangeEvent'
>;

export interface MemberOverview {
  readonly id: string;
  readonly kind: UserAccountKind;
  readonly status: UserAccountStatus;
  readonly suspendedUntil: Date | null;
  readonly createdAt: Date;
  readonly withdrawnAt: Date | null;
  readonly email: string | null;
  readonly emailVerifiedAt: Date | null;
  readonly nickname: string | null;
  readonly lastLoginAt: Date | null;
}

export interface MemberLoginFailures {
  readonly failureCount: number;
  readonly lastFailedAt: Date | null;
  readonly lockedUntil: Date | null;
  readonly lockRemainingSeconds: number;
}

export interface MemberAuthEvent {
  readonly id: string;
  readonly type: AuthSecurityEventType;
  readonly severity: AuthSecurityEventSeverity;
  /** The stored `<key version>:<hex>` HMAC of the email the event names. */
  readonly emailHash: string | null;
  readonly createdAt: Date;
}

export interface MemberAccountChange {
  readonly id: string;
  readonly type: AccountChangeEventType;
  readonly actorType: AccountChangeActorType;
  /** The admin audit row of a change an operator made; null for every other change. */
  readonly operatorAuditEventId: string | null;
  readonly createdAt: Date;
}

export interface MemberNicknameChange {
  readonly id: string;
  readonly source: DisplayIdentityNicknameChangeSource;
  readonly reason: DisplayIdentityNicknameChangeReason;
  readonly actorType: DisplayIdentityNicknameChangeActorType;
  /** The admin audit row of a nickname an operator replaced or put back; null for every other change. */
  readonly operatorAuditEventId: string | null;
  readonly previousNickname: string;
  readonly nextNickname: string;
  readonly changedAt: Date;
}

/** That a college or birth year changed; the values stay in the table. */
export interface MemberAcademicChange {
  readonly id: string;
  readonly source: AcademicIdentityChangeSource;
  readonly actorType: AcademicIdentityChangeActorType;
  readonly changedAt: Date;
}

export interface MemberDetail {
  readonly user: MemberOverview;
  /** null when no failed login is on record; a successful login clears the record. */
  readonly login: MemberLoginFailures | null;
  readonly authEvents: NewestFirst<MemberAuthEvent>;
  readonly accountChanges: NewestFirst<MemberAccountChange>;
  readonly nicknameChanges: NewestFirst<MemberNicknameChange>;
  readonly academicChanges: NewestFirst<MemberAcademicChange>;
}

/**
 * One member as an operator may see it, or null when no account has this id. Every read names its columns, so the
 * reader's role needs only those (role-grant-matrix.csv): no request IP or browser hash, no academic value, no secret.
 * A withdrawn member is only its id, kind, status and times. `now` is the database clock of the transaction.
 */
export async function readMemberDetail(
  tx: MemberDetailClient,
  userId: string,
  now: Date,
): Promise<MemberDetail | null> {
  const account = await tx.userAccount.findUnique({
    where: { id: userId },
    select: {
      id: true,
      kind: true,
      status: true,
      suspendedUntil: true,
      createdAt: true,
      deletedAt: true,
      email: true,
      emailNormalized: true,
      emailVerifiedAt: true,
      displayIdentity: { select: { nickname: true } },
    },
  });
  if (!account) return null;
  if (account.deletedAt !== null) return withdrawnMember(account, account.deletedAt);

  const failures = await tx.loginAttempt.findUnique({
    where: { emailNormalized: account.emailNormalized },
    select: { failureCount: true, lockedUntil: true, lastFailedAt: true },
  });
  const lastLogin = await tx.authSecurityEvent.findFirst({
    where: { targetUserId: userId, type: 'LOGIN_SUCCESS' },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  return {
    user: {
      id: account.id,
      kind: account.kind,
      status: account.status,
      suspendedUntil: account.suspendedUntil,
      createdAt: account.createdAt,
      withdrawnAt: null,
      email: account.email,
      emailVerifiedAt: account.emailVerifiedAt,
      nickname: account.displayIdentity?.nickname ?? null,
      lastLoginAt: lastLogin?.createdAt ?? null,
    },
    login: failures && {
      ...failures,
      lockRemainingSeconds: secondsUntil(failures.lockedUntil, now),
    },
    authEvents: await readAuthEvents(tx, account, now),
    ...(await readChanges(tx, userId)),
  };
}

/**
 * The member's events of the last 30 days. A failed login, a lockout and a mail event name no member, only the hash of
 * the address, so the hashes of the member's own logins find them. An address can pass to a new account after a
 * withdrawal: a hash finds only events that name no member and are not older than this account.
 */
async function readAuthEvents(
  tx: Pick<MemberDetailClient, 'authSecurityEvent'>,
  account: { readonly id: string; readonly createdAt: Date },
  now: Date,
): Promise<NewestFirst<MemberAuthEvent>> {
  // Grouped in the database: a member logs in many times and has one or two addresses.
  const own = await tx.authSecurityEvent.groupBy({
    by: ['emailHash'],
    where: {
      targetUserId: account.id,
      type: { in: [...LOGIN_EMAIL_EVENT_TYPES] },
      emailHash: { not: null },
    },
  });
  const hashes = own.flatMap((event) => event.emailHash ?? []);
  const rows = await tx.authSecurityEvent.findMany({
    where: {
      createdAt: { gte: new Date(now.getTime() - AUTH_EVENT_PERIOD_MS) },
      OR: [
        { targetUserId: account.id },
        {
          targetUserId: null,
          emailHash: { in: hashes },
          createdAt: { gte: account.createdAt },
        },
      ],
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: AUTH_EVENT_LIMIT + 1,
    select: { id: true, type: true, severity: true, emailHash: true, createdAt: true },
  });
  return newestFirst(rows, AUTH_EVENT_LIMIT);
}

async function readChanges(
  tx: Pick<
    MemberDetailClient,
    | 'accountChangeEvent'
    | 'userDisplayIdentityNicknameChangeEvent'
    | 'userAcademicIdentityChangeEvent'
  >,
  userId: string,
): Promise<Pick<MemberDetail, 'accountChanges' | 'nicknameChanges' | 'academicChanges'>> {
  const take = MEMBER_CHANGE_LIMIT + 1;
  const accountChanges = await tx.accountChangeEvent.findMany({
    where: { userId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take,
    select: { id: true, type: true, actorType: true, operatorAuditEventId: true, createdAt: true },
  });
  const nicknameChanges = await tx.userDisplayIdentityNicknameChangeEvent.findMany({
    where: { userId },
    orderBy: [{ changedAt: 'desc' }, { id: 'desc' }],
    take,
    select: {
      id: true,
      source: true,
      reason: true,
      actorType: true,
      operatorAuditEventId: true,
      previousNickname: true,
      nextNickname: true,
      changedAt: true,
    },
  });
  const academicChanges = await tx.userAcademicIdentityChangeEvent.findMany({
    where: { userId },
    orderBy: [{ changedAt: 'desc' }, { id: 'desc' }],
    take,
    select: { id: true, source: true, actorType: true, changedAt: true },
  });
  return {
    accountChanges: newestFirst(accountChanges, MEMBER_CHANGE_LIMIT),
    nicknameChanges: newestFirst(nicknameChanges, MEMBER_CHANGE_LIMIT),
    academicChanges: newestFirst(academicChanges, MEMBER_CHANGE_LIMIT),
  };
}

function withdrawnMember(
  account: Pick<MemberOverview, 'id' | 'kind' | 'status' | 'createdAt'>,
  withdrawnAt: Date,
): MemberDetail {
  const none = { items: [], truncated: false };
  return {
    user: {
      id: account.id,
      kind: account.kind,
      status: account.status,
      suspendedUntil: null,
      createdAt: account.createdAt,
      withdrawnAt,
      email: null,
      emailVerifiedAt: null,
      nickname: null,
      lastLoginAt: null,
    },
    login: null,
    authEvents: none,
    accountChanges: none,
    nicknameChanges: none,
    academicChanges: none,
  };
}

/** Whole seconds left, rounded up so a lock that still holds never reads as 0. */
function secondsUntil(until: Date | null, now: Date): number {
  return until === null ? 0 : Math.max(0, Math.ceil((until.getTime() - now.getTime()) / 1_000));
}
