import { describe, expect, it } from 'vitest';
import {
  backofficeAcademicGrantRequestSchema,
  backofficeAcademicGrantResponseSchema,
  backofficeCodeMailLookupRequestSchema,
  backofficeCodeMailLookupResponseSchema,
  backofficePermissionSchema,
  backofficeUserDetailQuerySchema,
  backofficeUserDetailResponseSchema,
  backofficeUserLookupRequestSchema,
  backofficeUserSessionEndRequestSchema,
  backofficeUserSessionEndResponseSchema,
} from '@repo/shared/backoffice';

const USER_ID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const EVENT_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const AT = '2026-12-22T03:04:05.000Z';

const codeMail = {
  requests: {
    items: [
      {
        requestedAt: AT,
        purpose: 'SIGNUP',
        mail: { status: 'FAILED', attemptCount: 3, failureCategory: 'THROTTLED', completedAt: AT },
      },
      { requestedAt: AT, purpose: 'FIND_EMAIL', mail: null },
    ],
    truncated: false,
  },
  limits: [
    { purpose: 'SIGNUP', windowSeconds: 600, requestCount: 5, limit: 5, retryAfterSeconds: 120 },
    {
      purpose: 'FIND_EMAIL',
      windowSeconds: 600,
      requestCount: 1,
      limit: 5,
      retryAfterSeconds: null,
    },
  ],
};
const detail = {
  user: {
    id: USER_ID,
    kind: 'MEMBER',
    status: 'SUSPENDED',
    suspendedUntil: AT,
    createdAt: AT,
    withdrawnAt: null,
    email: 'member@example.com',
    emailVerifiedAt: AT,
    nickname: '도토리',
    lastLoginAt: null,
  },
  login: { failureCount: 5, lastFailedAt: AT, lockedUntil: AT, lockRemainingSeconds: 0 },
  authEvents: {
    items: [
      {
        id: EVENT_ID,
        type: 'LOGIN_FAILURE',
        severity: 'WARNING',
        occurredAt: AT,
        emailHashPrefix: '0a1b2c3d',
      },
    ],
    truncated: true,
  },
  accountChanges: {
    items: [
      {
        id: EVENT_ID,
        type: 'PASSWORD_CHANGED',
        actorType: 'USER',
        operatorAuditEventId: null,
        occurredAt: AT,
      },
    ],
    truncated: false,
  },
  nicknameChanges: {
    items: [
      {
        id: EVENT_ID,
        source: 'USER_SELF',
        reason: 'USER_REQUEST',
        actorType: 'USER',
        previousNickname: '알밤',
        nextNickname: '도토리',
        operatorAuditEventId: null,
        changedAt: AT,
      },
    ],
    truncated: false,
  },
  academicChanges: {
    items: [{ id: EVENT_ID, source: 'USER_SELF', actorType: 'USER', changedAt: AT }],
    truncated: false,
  },
  codeMail,
};
const empty = { items: [], truncated: false };

interface Schema {
  safeParse(value: unknown): {
    success: boolean;
    error?: { issues: readonly { path: PropertyKey[] }[] };
  };
}
const passes = (schema: Schema, value: unknown) => schema.safeParse(value).success;
const issuePaths = (schema: Schema, value: unknown) =>
  schema.safeParse(value).error?.issues.map((issue) => issue.path.join('.')) ?? [];

/** Every object inside a value, as the path to it; the value itself is the empty path. */
function objectPaths(value: unknown, path: (string | number)[] = []): (string | number)[][] {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => objectPaths(item, [...path, index]));
  }
  if (value === null || typeof value !== 'object') {
    return [];
  }
  return [
    path,
    ...Object.entries(value).flatMap(([key, item]) => objectPaths(item, [...path, key])),
  ];
}
function withUnknownField(value: unknown, path: readonly (string | number)[]): unknown {
  const copy = JSON.parse(JSON.stringify(value)) as Record<string | number, unknown>;
  const target = path.reduce<Record<string | number, unknown>>(
    (node, key) => node[key] as Record<string | number, unknown>,
    copy,
  );
  target['collegeCode'] = 'ENGINEERING';
  return copy;
}

describe('backoffice member operations request contract', () => {
  it('names the six member operations permissions', () => {
    for (const permission of [
      'admin:user:read',
      'admin:user:session-end',
      'admin:user:nickname-enforce',
      'admin:user:academic-grant',
      'admin:moderation:term-write',
      'admin:moderation:nickname-review',
    ]) {
      expect(passes(backofficePermissionSchema, permission), permission).toBe(true);
    }
  });

  it('finds a member by the whole email or the whole nickname, one of the two', () => {
    expect(
      backofficeUserLookupRequestSchema.parse({
        email: ' Member@Example.COM ',
        purpose: 'SUPPORT_HANDLING',
      }),
    ).toEqual({ email: 'member@example.com', purpose: 'SUPPORT_HANDLING' });
    expect(
      backofficeUserLookupRequestSchema.parse({ nickname: ' 도토리 ', purpose: 'NICKNAME_REVIEW' }),
    ).toEqual({ nickname: '도토리', purpose: 'NICKNAME_REVIEW' });
    for (const body of [
      { purpose: 'SUPPORT_HANDLING' },
      { email: 'member@example.com', nickname: '도토리', purpose: 'SUPPORT_HANDLING' },
      { email: 'member', purpose: 'SUPPORT_HANDLING' },
      { nickname: '   ', purpose: 'SUPPORT_HANDLING' },
      { nickname: '가'.repeat(41), purpose: 'SUPPORT_HANDLING' },
    ]) {
      expect(passes(backofficeUserLookupRequestSchema, body), JSON.stringify(body)).toBe(false);
    }
  });

  it('opens member data for a listed purpose only, with no free text reason', () => {
    const lookup = { email: 'member@example.com' };
    for (const purpose of [
      'SUPPORT_HANDLING',
      'REPORT_REVIEW',
      'APPEAL_REVIEW',
      'NICKNAME_REVIEW',
    ]) {
      expect(passes(backofficeUserDetailQuerySchema, { purpose }), purpose).toBe(true);
    }
    for (const purpose of ['CURIOSITY', '회원 문의 확인', undefined]) {
      expect(passes(backofficeUserLookupRequestSchema, { ...lookup, purpose })).toBe(false);
      expect(passes(backofficeUserDetailQuerySchema, { purpose })).toBe(false);
      expect(passes(backofficeCodeMailLookupRequestSchema, { ...lookup, purpose })).toBe(false);
    }
  });

  it('acts on a member for a listed reason only', () => {
    for (const reason of ['MEMBER_REQUEST', 'TAKEOVER_SUSPECTED', 'SECURITY_RESPONSE']) {
      expect(passes(backofficeUserSessionEndRequestSchema, { reason }), reason).toBe(true);
    }
    expect(passes(backofficeUserSessionEndRequestSchema, { reason: 'REVIEW_FINDING' })).toBe(false);
    for (const kind of ['COLLEGE', 'BIRTH_YEAR', 'CAMPUS', 'GENDER']) {
      for (const reason of ['MEMBER_REQUEST', 'REVIEW_FINDING']) {
        expect(passes(backofficeAcademicGrantRequestSchema, { kind, reason }), kind).toBe(true);
      }
    }
    expect(
      passes(backofficeAcademicGrantRequestSchema, { kind: 'NICKNAME', reason: 'MEMBER_REQUEST' }),
    ).toBe(false);
    expect(
      passes(backofficeAcademicGrantRequestSchema, { kind: 'COLLEGE', reason: '학과 이전' }),
    ).toBe(false);
  });

  it('refuses unknown request fields', () => {
    const purpose = 'SUPPORT_HANDLING';
    const requests: [string, Schema, object][] = [
      ['lookup', backofficeUserLookupRequestSchema, { email: 'member@example.com', purpose }],
      ['detail', backofficeUserDetailQuerySchema, { purpose }],
      [
        'code mail',
        backofficeCodeMailLookupRequestSchema,
        { email: 'member@example.com', purpose },
      ],
      ['session end', backofficeUserSessionEndRequestSchema, { reason: 'MEMBER_REQUEST' }],
      [
        'academic grant',
        backofficeAcademicGrantRequestSchema,
        { kind: 'COLLEGE', reason: 'MEMBER_REQUEST' },
      ],
    ];
    for (const [name, schema, body] of requests) {
      expect(passes(schema, body), name).toBe(true);
      expect(passes(schema, { ...body, note: 'free text' }), name).toBe(false);
    }
  });
});

describe('backoffice member operations response contract', () => {
  it('shows the panels of a member and refuses an unknown field in any of them', () => {
    expect(backofficeUserDetailResponseSchema.parse(detail)).toEqual(detail);
    const paths = objectPaths(detail);
    expect(paths).toHaveLength(18);
    for (const path of paths) {
      expect(
        passes(backofficeUserDetailResponseSchema, withUnknownField(detail, path)),
        path.join('.') || 'response',
      ).toBe(false);
    }
  });

  it('shows a withdrawn member without email and nickname', () => {
    const withdrawn = {
      user: {
        ...detail.user,
        status: 'ACTIVE',
        suspendedUntil: null,
        withdrawnAt: AT,
        email: null,
        emailVerifiedAt: null,
        nickname: null,
      },
      login: null,
      authEvents: empty,
      accountChanges: empty,
      nicknameChanges: empty,
      academicChanges: empty,
      codeMail: null,
    };
    expect(backofficeUserDetailResponseSchema.parse(withdrawn)).toEqual(withdrawn);
    expect(
      issuePaths(backofficeUserDetailResponseSchema, {
        ...withdrawn,
        user: { ...withdrawn.user, email: 'member@example.com', nickname: '도토리' },
      }),
    ).toEqual(['user.email', 'user.nickname']);
  });

  it('shows a withdrawn member without any record of a panel', () => {
    const withdrawn = {
      ...detail,
      user: { ...detail.user, withdrawnAt: AT, email: null, nickname: null },
    };
    expect(issuePaths(backofficeUserDetailResponseSchema, withdrawn)).toEqual([
      'login',
      'codeMail',
      'authEvents',
      'accountChanges',
      'nicknameChanges',
      'academicChanges',
    ]);
  });

  it('names the audit event of exactly the changes an operator made', () => {
    const [account] = detail.accountChanges.items;
    const [nickname] = detail.nicknameChanges.items;
    const changedBy = (actorType: string, operatorAuditEventId: unknown) => {
      const change = { actorType, operatorAuditEventId };
      return {
        ...detail,
        accountChanges: { items: [{ ...account, ...change }], truncated: false },
        nicknameChanges: { items: [{ ...nickname, ...change }], truncated: false },
      };
    };
    for (const [actorType, id] of [
      ['ADMIN', EVENT_ID],
      ['USER', null],
      ['SYSTEM', null],
    ] as const) {
      expect(passes(backofficeUserDetailResponseSchema, changedBy(actorType, id)), actorType).toBe(
        true,
      );
    }
    for (const [actorType, id] of [
      ['ADMIN', null],
      ['USER', EVENT_ID],
      ['SYSTEM', EVENT_ID],
      ['USER', undefined],
      ['ADMIN', 'operator@example.com'],
    ] as const) {
      expect(
        issuePaths(backofficeUserDetailResponseSchema, changedBy(actorType, id)),
        `${actorType} ${String(id)}`,
      ).toEqual([
        'accountChanges.items.0.operatorAuditEventId',
        'nicknameChanges.items.0.operatorAuditEventId',
      ]);
    }
  });

  it('keeps the email hash to its first eight characters', () => {
    const withPrefix = (emailHashPrefix: string | null) => ({
      ...detail,
      authEvents: {
        items: [{ ...detail.authEvents.items[0], emailHashPrefix }],
        truncated: false,
      },
    });
    expect(passes(backofficeUserDetailResponseSchema, withPrefix(null))).toBe(true);
    for (const prefix of ['v1:0a1b2c', '0A1B2C3D', 'a'.repeat(64)]) {
      expect(passes(backofficeUserDetailResponseSchema, withPrefix(prefix)), prefix).toBe(false);
    }
  });

  it('bounds the lists and the remaining lock time', () => {
    const event = detail.authEvents.items[0];
    const change = detail.accountChanges.items[0];
    const list = (item: unknown, length: number) => ({
      items: Array.from({ length }, () => item),
      truncated: true,
    });
    expect(
      passes(backofficeUserDetailResponseSchema, {
        ...detail,
        authEvents: list(event, 100),
        accountChanges: list(change, 50),
      }),
    ).toBe(true);
    expect(
      issuePaths(backofficeUserDetailResponseSchema, {
        ...detail,
        authEvents: list(event, 101),
        accountChanges: list(change, 51),
        login: { ...detail.login, lockRemainingSeconds: -1 },
      }).sort(),
    ).toEqual(['accountChanges.items', 'authEvents.items', 'login.lockRemainingSeconds']);
  });

  it('shows code requests with or without a sent mail, and never the code or the address', () => {
    expect(backofficeCodeMailLookupResponseSchema.parse(codeMail)).toEqual(codeMail);
    for (const path of objectPaths(codeMail)) {
      expect(
        passes(backofficeCodeMailLookupResponseSchema, withUnknownField(codeMail, path)),
        path.join('.') || 'response',
      ).toBe(false);
    }
  });

  it('answers an ended session count and the granted kind', () => {
    expect(passes(backofficeUserSessionEndResponseSchema, { endedSessionCount: 0 })).toBe(true);
    expect(passes(backofficeUserSessionEndResponseSchema, { endedSessionCount: -1 })).toBe(false);
    expect(
      passes(backofficeUserSessionEndResponseSchema, { endedSessionCount: 1, userId: USER_ID }),
    ).toBe(false);
    expect(passes(backofficeAcademicGrantResponseSchema, { kind: 'BIRTH_YEAR' })).toBe(true);
    expect(
      passes(backofficeAcademicGrantResponseSchema, { kind: 'BIRTH_YEAR', birthYear: 2004 }),
    ).toBe(false);
  });
});
