import type {
  AuthEventAccount,
  AuthEventChartType,
  AuthEventDailyResponse,
  AuthEventListResponse,
  BackofficeCodeMailLookupResponse,
  BackofficeUserDetailResponse,
  SessionInfoResponse,
  SignupFunnelResponse,
} from '@repo/shared/backoffice';
import type { ActiveSession } from '../../server/session';
import { activeSupportOperator } from './support-fixtures';

// Member story fixtures (design guide ⑨): made-up members, addresses, ids and counts only (public repository).

/** The case handling role with every member and word list permission its screens ask for. */
export const activeCaseOperator: ActiveSession = {
  ...activeSupportOperator,
  session: {
    ...activeSupportOperator.session,
    permissions: [
      ...activeSupportOperator.session.permissions,
      'admin:user:read',
      'admin:user:session-end',
      'admin:user:academic-grant',
      'admin:user:nickname-enforce',
      'admin:moderation:term-write',
      'admin:moderation:nickname-review',
      'admin:feedback:read',
    ],
  } satisfies SessionInfoResponse,
};

export const MEMBER_ID = '6c2f1a80-0000-4000-8000-00000000d001';
export const MEMBER_EMAIL = 'member-one@example.test';
export const REVIEW_ITEM_ID = '91d3b7e2-0000-4000-8000-00000000d101';

const id = (head: string, tail: string) => `${head}-0000-4000-8000-00000000${tail}`;

export const codeMail: BackofficeCodeMailLookupResponse = {
  requests: {
    items: [
      {
        requestedAt: '2026-12-23T01:12:00.000Z',
        purpose: 'RESET_PASSWORD',
        mail: {
          status: 'ACCEPTED',
          attemptCount: 1,
          failureCategory: null,
          completedAt: '2026-12-23T01:12:03.000Z',
        },
      },
      {
        requestedAt: '2026-12-22T10:41:00.000Z',
        purpose: 'RESET_PASSWORD',
        mail: {
          status: 'FAILED',
          attemptCount: 3,
          failureCategory: 'TRANSIENT',
          completedAt: '2026-12-22T10:44:20.000Z',
        },
      },
      {
        requestedAt: '2026-12-20T05:03:00.000Z',
        purpose: 'CHANGE_PASSWORD',
        mail: {
          status: 'SUPERSEDED',
          attemptCount: 0,
          failureCategory: null,
          completedAt: null,
        },
      },
    ],
    truncated: false,
  },
  limits: [
    {
      purpose: 'SIGNUP',
      windowSeconds: 3_600,
      requestCount: 0,
      limit: 9,
      retryAfterSeconds: null,
    },
    {
      purpose: 'RESET_PASSWORD',
      windowSeconds: 3_600,
      requestCount: 9,
      limit: 9,
      retryAfterSeconds: 1_260,
    },
    {
      purpose: 'CHANGE_PASSWORD',
      windowSeconds: 3_600,
      requestCount: 1,
      limit: 9,
      retryAfterSeconds: null,
    },
  ],
};

export const member: BackofficeUserDetailResponse = {
  user: {
    id: MEMBER_ID,
    kind: 'MEMBER',
    status: 'ACTIVE',
    suspendedUntil: null,
    createdAt: '2026-09-02T03:10:00.000Z',
    withdrawnAt: null,
    email: MEMBER_EMAIL,
    emailVerifiedAt: '2026-09-02T03:09:12.000Z',
    nickname: '푸른고래',
    lastLoginAt: '2026-12-22T12:30:00.000Z',
  },
  login: {
    failureCount: 4,
    lastFailedAt: '2026-12-23T01:05:00.000Z',
    lockedUntil: '2026-12-23T01:35:00.000Z',
    lockRemainingSeconds: 1_080,
  },
  authEvents: {
    items: [
      {
        id: id('a1000001', 'e001'),
        type: 'LOGIN_LOCKOUT',
        severity: 'WARNING',
        occurredAt: '2026-12-23T01:05:00.000Z',
        emailHashPrefix: '3fa91c07',
      },
      {
        id: id('a1000002', 'e002'),
        type: 'LOGIN_FAILURE',
        severity: 'INFO',
        occurredAt: '2026-12-23T01:04:41.000Z',
        emailHashPrefix: '3fa91c07',
      },
      {
        id: id('a1000003', 'e003'),
        type: 'LOGIN_SUCCESS',
        severity: 'INFO',
        occurredAt: '2026-12-22T12:30:00.000Z',
        emailHashPrefix: '3fa91c07',
      },
      {
        id: id('a1000004', 'e004'),
        type: 'MAIL_SEND_FAILURE',
        severity: 'WARNING',
        occurredAt: '2026-12-22T10:44:20.000Z',
        emailHashPrefix: '3fa91c07',
      },
      {
        id: id('a1000005', 'e005'),
        type: 'SESSION_REFRESH_SUCCESS',
        severity: 'INFO',
        occurredAt: '2026-12-21T08:00:00.000Z',
        emailHashPrefix: null,
      },
    ],
    truncated: false,
  },
  accountChanges: {
    items: [
      {
        id: id('b1000001', 'e101'),
        type: 'SESSIONS_ENDED_BY_OPERATOR',
        actorType: 'ADMIN',
        operatorAuditEventId: id('e7710c3a', 'e901'),
        occurredAt: '2026-12-10T02:20:00.000Z',
      },
      {
        id: id('b1000002', 'e102'),
        type: 'PASSWORD_RESET',
        actorType: 'USER',
        operatorAuditEventId: null,
        occurredAt: '2026-12-10T02:05:00.000Z',
      },
      {
        id: id('b1000003', 'e103'),
        type: 'ACCOUNT_CREATED',
        actorType: 'USER',
        operatorAuditEventId: null,
        occurredAt: '2026-09-02T03:10:00.000Z',
      },
    ],
    truncated: false,
  },
  nicknameChanges: {
    items: [
      {
        id: id('c1000001', 'e201'),
        source: 'USER_SELF',
        reason: 'USER_REQUEST',
        actorType: 'USER',
        previousNickname: '작은고래',
        nextNickname: '푸른고래',
        operatorAuditEventId: null,
        changedAt: '2026-10-04T06:00:00.000Z',
      },
    ],
    truncated: false,
  },
  academicChanges: { items: [], truncated: false },
  codeMail,
};

/** Nothing on record yet: just signed up. */
export const newMember: BackofficeUserDetailResponse = {
  ...member,
  user: { ...member.user, id: id('7d3a2b91', 'd002'), nickname: '새벽산책', lastLoginAt: null },
  login: null,
  authEvents: { items: [], truncated: false },
  accountChanges: { items: [], truncated: false },
  nicknameChanges: { items: [], truncated: false },
  codeMail: { requests: { items: [], truncated: false }, limits: codeMail.limits.slice(0, 1) },
};

export const suspendedMember: BackofficeUserDetailResponse = {
  ...member,
  user: { ...member.user, status: 'SUSPENDED', suspendedUntil: '2026-12-30T15:00:00.000Z' },
};

export const monitoringMember: BackofficeUserDetailResponse = {
  ...newMember,
  user: {
    ...newMember.user,
    kind: 'SYNTHETIC_UNATTENDED',
    email: 'monitoring@example.test',
    nickname: '점검하나',
  },
};

export const withdrawnMember: BackofficeUserDetailResponse = {
  user: {
    ...member.user,
    withdrawnAt: '2026-12-01T04:00:00.000Z',
    email: null,
    emailVerifiedAt: null,
    nickname: null,
    lastLoginAt: null,
  },
  login: null,
  authEvents: { items: [], truncated: false },
  accountChanges: { items: [], truncated: false },
  nicknameChanges: { items: [], truncated: false },
  academicChanges: { items: [], truncated: false },
  codeMail: null,
};

/** Every row the response can carry and the longest values it allows. */
export const longMember: BackofficeUserDetailResponse = {
  ...member,
  user: {
    ...member.user,
    email: `${'long.member.address.'.repeat(5)}end@students.example.test`,
    nickname: '가나다라마바사아자차카타파하가나다라마바사아자차카타파하가나다라마바사아자차카타',
  },
  authEvents: {
    items: Array.from({ length: 100 }, (_, index) => ({
      id: id(`a2${String(index).padStart(6, '0')}`, 'e301'),
      type: index % 7 ? 'LOGIN_SUCCESS' : 'LOGIN_FAILURE',
      severity: 'INFO' as const,
      occurredAt: new Date(
        Date.parse('2026-12-23T00:00:00.000Z') - index * 5_400_000,
      ).toISOString(),
      emailHashPrefix: '3fa91c07',
    })),
    truncated: true,
  },
};

// Made-up counts with a fixed shape: a busy week near the end, and a mail outage of two days.
function dailyCounts(from: string, to: string): AuthEventDailyResponse {
  const base: Record<AuthEventChartType, Record<AuthEventAccount, number>> = {
    LOGIN_FAILURE: { MEMBER: 14, SYNTHETIC: 1, NONE: 6 },
    LOGIN_LOCKOUT: { MEMBER: 2, SYNTHETIC: 0, NONE: 0 },
    VERIFICATION_CODE_REQUESTED: { MEMBER: 9, SYNTHETIC: 2, NONE: 21 },
    MAIL_SEND_FAILURE: { MEMBER: 0, SYNTHETIC: 0, NONE: 0 },
  };
  const counts: AuthEventDailyResponse['counts'] = [];
  const end = Date.parse(to);
  for (let at = Date.parse(from), day = 0; at <= end; at += 86_400_000, day += 1) {
    const date = new Date(at).toISOString().slice(0, 10);
    const left = Math.round((end - at) / 86_400_000);
    const swing = [0.7, 1.1, 0.9, 1.3, 1, 0.5, 0.4][day % 7] ?? 1;
    const busy = left >= 2 && left <= 5 ? 2.4 : 1;
    for (const type of Object.keys(base) as AuthEventChartType[]) {
      for (const account of Object.keys(base[type]) as AuthEventAccount[]) {
        const outage = type === 'MAIL_SEND_FAILURE' && (left === 8 || left === 9);
        const count = outage
          ? { MEMBER: 5, SYNTHETIC: 1, NONE: 11 }[account]
          : Math.round(base[type][account] * swing * (account === 'SYNTHETIC' ? 1 : busy));
        if (count > 0) counts.push({ date, type, account, count });
      }
    }
  }
  return { from, to, counts };
}

export const daily30: AuthEventDailyResponse = dailyCounts('2026-11-24', '2026-12-23');
export const daily90: AuthEventDailyResponse = dailyCounts('2026-09-25', '2026-12-23');
export const dailyQuiet: AuthEventDailyResponse = {
  from: '2026-12-17',
  to: '2026-12-23',
  counts: [],
};

export const authEventList: AuthEventListResponse = {
  events: [
    {
      id: id('d1000001', 'e401'),
      type: 'LOGIN_LOCKOUT',
      severity: 'WARNING',
      occurredAt: '2026-12-23T01:05:00.000Z',
      account: 'MEMBER',
      emailHashPrefix: '3fa91c07',
    },
    {
      id: id('d1000002', 'e402'),
      type: 'VERIFICATION_CODE_REQUESTED',
      severity: 'INFO',
      occurredAt: '2026-12-23T00:58:10.000Z',
      account: 'NONE',
      emailHashPrefix: 'b07d2e51',
    },
    {
      id: id('d1000003', 'e403'),
      type: 'LOGIN_SUCCESS',
      severity: 'INFO',
      occurredAt: '2026-12-23T00:50:00.000Z',
      account: 'SYNTHETIC',
      emailHashPrefix: '90ac4410',
    },
    {
      id: id('d1000004', 'e404'),
      type: 'SESSION_TOKEN_REUSE_DETECTED',
      severity: 'CRITICAL',
      occurredAt: '2026-12-22T22:14:35.000Z',
      account: 'MEMBER',
      emailHashPrefix: null,
    },
  ],
  nextPage: { beforeTime: '2026-12-22T22:14:35.000Z', beforeId: id('d1000004', 'e404') },
};

const MEASURED_AT = '2026-12-23T01:00:00.000Z';
export const signupFunnels: {
  readonly week: SignupFunnelResponse;
  readonly month: SignupFunnelResponse;
} = {
  week: {
    days: 7,
    measuredAt: MEASURED_AT,
    signedUpCount: 42,
    emailVerifiedCount: 42,
    firstLoginCount: 31,
  },
  month: {
    days: 30,
    measuredAt: MEASURED_AT,
    signedUpCount: 168,
    emailVerifiedCount: 168,
    firstLoginCount: 139,
  },
};
