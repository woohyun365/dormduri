import type { MemberAuthEvent, MemberDetail, NewestFirst } from '@repo/account-data-access';
import type { BackofficeUserDetailResponse } from '@repo/shared/backoffice';

/** No route changes a member's account or nickname for an operator yet, so no change names an audit event. */
const NO_OPERATOR_CHANGE = null;
const EMAIL_HASH = /^[^:]+:([a-f0-9]{8})[a-f0-9]*$/u;

/** The member as the shared contract sends it: times as text, and of an email hash only its first characters. */
export function toUserDetailResponse(member: MemberDetail): BackofficeUserDetailResponse {
  const { user, login } = member;
  return {
    user: {
      ...user,
      suspendedUntil: isoOrNull(user.suspendedUntil),
      createdAt: user.createdAt.toISOString(),
      withdrawnAt: isoOrNull(user.withdrawnAt),
      emailVerifiedAt: isoOrNull(user.emailVerifiedAt),
      lastLoginAt: isoOrNull(user.lastLoginAt),
    },
    login: login && {
      failureCount: login.failureCount,
      lastFailedAt: isoOrNull(login.lastFailedAt),
      lockedUntil: isoOrNull(login.lockedUntil),
      lockRemainingSeconds: login.lockRemainingSeconds,
    },
    authEvents: listOf(member.authEvents, ({ id, type, severity, emailHash, createdAt }) => ({
      id,
      type,
      severity,
      occurredAt: createdAt.toISOString(),
      emailHashPrefix: emailHashPrefix(emailHash),
    })),
    accountChanges: listOf(member.accountChanges, ({ id, type, actorType, createdAt }) => ({
      id,
      type,
      actorType,
      operatorAuditEventId: NO_OPERATOR_CHANGE,
      occurredAt: createdAt.toISOString(),
    })),
    nicknameChanges: listOf(member.nicknameChanges, ({ changedAt, ...change }) => ({
      ...change,
      operatorAuditEventId: NO_OPERATOR_CHANGE,
      changedAt: changedAt.toISOString(),
    })),
    academicChanges: listOf(member.academicChanges, ({ changedAt, ...change }) => ({
      ...change,
      changedAt: changedAt.toISOString(),
    })),
    // The code mail lookup is not served yet; the screen shows its own state for null.
    codeMail: null,
  };
}

/** Drops the key version and all but the first characters of the stored `<key version>:<hex>` hash. */
export function emailHashPrefix(emailHash: MemberAuthEvent['emailHash']): string | null {
  return EMAIL_HASH.exec(emailHash ?? '')?.[1] ?? null;
}

function listOf<Row, Item>(list: NewestFirst<Row>, item: (row: Row) => Item) {
  return { items: list.items.map(item), truncated: list.truncated };
}

function isoOrNull(value: Date | null): string | null {
  return value?.toISOString() ?? null;
}
