import { describe, expect, it } from 'vitest';
import {
  moderationTermCreateRequestSchema,
  moderationTermListQuerySchema,
  moderationTermListResponseSchema,
  moderationTermSchema,
  moderationTermUpdateRequestSchema,
  moderationTermWriteResponseSchema,
  nicknameEnforceRequestSchema,
  nicknameEnforceResponseSchema,
  nicknameRecheckResponseSchema,
  nicknameRestoreOutcomeSchema,
  nicknameReviewDismissRequestSchema,
  nicknameReviewDismissResponseSchema,
  nicknameReviewListQuerySchema,
  nicknameReviewListResponseSchema,
} from '@repo/shared/backoffice';

const ID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const OTHER_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const AT = '2026-12-23T03:04:05.000Z';

const term = {
  id: ID,
  term: '금칙어',
  category: 'BLOCKED_TEXT',
  matchMode: 'INCLUDES',
  surface: 'ALL',
  source: 'OPERATIONS',
  isActive: true,
  createdAt: AT,
  updatedAt: AT,
};
const recheck = { checkedAt: AT, checkedCount: 1200, openedCount: 2, clearedCount: 0 };
const create = {
  term: '금칙어',
  category: 'BLOCKED_TEXT',
  matchMode: 'INCLUDES',
  surface: 'ALL',
  reason: 'REVIEW_FINDING',
};
const update = {
  category: 'BLOCKED_TEXT',
  matchMode: 'EXACT',
  surface: 'NICKNAME',
  isActive: false,
  expectedUpdatedAt: AT,
  reason: 'FALSE_POSITIVE',
};
const openItem = { id: ID, userId: OTHER_ID, status: 'OPEN', detectedAt: AT, closedAt: null };
const reviewList = { items: [openItem], nextPage: null, openCount: 1, lastRecheck: recheck };
const enforce = {
  expectedNickname: '도토리',
  reason: 'RESERVED_OR_BLOCKED_TERM',
  category: 'HATE_OR_DISCRIMINATION',
};
const enforced = { temporaryNickname: '임시닉네임1234', contentMeasureId: ID, enforcedAt: AT };
const cursor = { beforeTime: AT, beforeId: ID };

interface Schema {
  safeParse(value: unknown): {
    success: boolean;
    error?: { issues: readonly { path: PropertyKey[] }[] };
  };
}
const passes = (schema: Schema, value: unknown) => schema.safeParse(value).success;
const issuePaths = (schema: Schema, value: unknown) =>
  schema.safeParse(value).error?.issues.map((issue) => issue.path.join('.')) ?? [];

describe('backoffice word list contract', () => {
  it('adds a term with a listed reason and trims it', () => {
    expect(moderationTermCreateRequestSchema.parse({ ...create, term: ' 금칙어 ' })).toEqual(
      create,
    );
    for (const reason of ['REVIEW_FINDING', 'POLICY_UPDATE', 'FALSE_POSITIVE']) {
      expect(passes(moderationTermCreateRequestSchema, { ...create, reason }), reason).toBe(true);
      expect(passes(moderationTermUpdateRequestSchema, { ...update, reason }), reason).toBe(true);
    }
    expect(issuePaths(moderationTermCreateRequestSchema, { ...create, reason: '욕설' })).toEqual([
      'reason',
    ]);
  });

  it('refuses a term that the matching would read as empty', () => {
    for (const text of ['', '   ', '!!!', '_-_', '★', '가'.repeat(101)]) {
      expect(issuePaths(moderationTermCreateRequestSchema, { ...create, term: text })).toContain(
        'term',
      );
    }
    for (const text of ['ㅅㅂ', 'kys', '18', '탈퇴한 사용자']) {
      expect(passes(moderationTermCreateRequestSchema, { ...create, term: text }), text).toBe(true);
    }
  });

  it('keeps a reserved nickname to nicknames', () => {
    const written: [Schema, object][] = [
      [moderationTermCreateRequestSchema, create],
      [moderationTermUpdateRequestSchema, update],
      [moderationTermSchema, term],
    ];
    for (const [schema, value] of written) {
      const reserved = { ...value, category: 'RESERVED_NICKNAME' };
      expect(passes(schema, { ...reserved, surface: 'NICKNAME' })).toBe(true);
      for (const surface of ['ALL', 'INTRO']) {
        expect(issuePaths(schema, { ...reserved, surface })).toEqual(['surface']);
      }
    }
  });

  it('changes how the read term applies, not the word or its source', () => {
    expect(moderationTermUpdateRequestSchema.parse(update)).toEqual(update);
    for (const field of [{ term: '다른 말' }, { source: 'REFERENCE' }]) {
      expect(passes(moderationTermUpdateRequestSchema, { ...update, ...field })).toBe(false);
    }
    expect(
      issuePaths(moderationTermUpdateRequestSchema, { ...update, category: undefined }),
    ).toEqual(['category']);
    expect(passes(moderationTermCreateRequestSchema, { ...create, source: 'REFERENCE' })).toBe(
      false,
    );
    expect(
      issuePaths(moderationTermUpdateRequestSchema, { ...update, expectedUpdatedAt: undefined }),
    ).toEqual(['expectedUpdatedAt']);
  });

  it('lists terms in pages of whole cursors', () => {
    expect(moderationTermListQuerySchema.parse({ text: '금칙', active: 'true' })).toEqual({
      text: '금칙',
      active: true,
      limit: 50,
    });
    expect(moderationTermListQuerySchema.parse({ active: 'false' }).active).toBe(false);
    expect(passes(moderationTermListQuerySchema, { active: 'yes' })).toBe(false);
    expect(
      passes(moderationTermListQuerySchema, { beforeTime: AT, beforeId: ID, limit: '100' }),
    ).toBe(true);
    expect(passes(moderationTermListQuerySchema, { beforeTime: AT })).toBe(false);
    expect(passes(moderationTermListQuerySchema, { limit: '101' })).toBe(false);
    const page = { terms: [term], nextPage: { beforeTime: AT, beforeId: ID } };
    expect(moderationTermListResponseSchema.parse(page)).toEqual(page);
  });

  it('answers a saved term also when the check after it failed', () => {
    for (const result of [recheck, null]) {
      expect(passes(moderationTermWriteResponseSchema, { term, recheck: result })).toBe(true);
    }
    expect(passes(moderationTermWriteResponseSchema, { term })).toBe(false);
    expect(passes(nicknameRecheckResponseSchema, { recheck })).toBe(true);
    expect(passes(nicknameRecheckResponseSchema, { recheck: null })).toBe(false);
  });
});

describe('backoffice nickname review contract', () => {
  it('lists open items first by default and never shows a nickname', () => {
    expect(nicknameReviewListQuerySchema.parse({})).toEqual({ status: 'OPEN', limit: 50 });
    expect(nicknameReviewListResponseSchema.parse(reviewList)).toEqual(reviewList);
    expect(passes(nicknameReviewListResponseSchema, { ...reviewList, lastRecheck: null })).toBe(
      true,
    );
    expect(
      passes(nicknameReviewListResponseSchema, {
        ...reviewList,
        items: [{ ...openItem, nickname: '도토리' }],
      }),
    ).toBe(false);
  });

  it('has a closing time exactly on a closed item', () => {
    for (const status of ['DISMISSED', 'ENFORCED', 'CLEARED']) {
      const item = { ...openItem, status, closedAt: AT };
      expect(passes(nicknameReviewDismissResponseSchema, { item }), status).toBe(true);
      expect(
        issuePaths(nicknameReviewDismissResponseSchema, { item: { ...item, closedAt: null } }),
      ).toEqual(['item.closedAt']);
    }
    expect(
      issuePaths(nicknameReviewDismissResponseSchema, { item: { ...openItem, closedAt: AT } }),
    ).toEqual(['item.closedAt']);
  });

  it('replaces the judged nickname for a listed reason, without a chosen value', () => {
    for (const reason of ['RESERVED_OR_BLOCKED_TERM', 'REPORT_REVIEW', 'SAFETY_INCIDENT']) {
      expect(passes(nicknameEnforceRequestSchema, { ...enforce, reason }), reason).toBe(true);
    }
    expect(passes(nicknameEnforceRequestSchema, { ...enforce, reason: 'ADMIN_MANUAL' })).toBe(
      false,
    );
    expect(issuePaths(nicknameEnforceRequestSchema, { reason: enforce.reason })).toEqual([
      'expectedNickname',
      'category',
    ]);
    expect(issuePaths(nicknameEnforceRequestSchema, { ...enforce, category: '욕설' })).toEqual([
      'category',
    ]);
    expect(passes(nicknameEnforceRequestSchema, { ...enforce, nextNickname: '새이름' })).toBe(
      false,
    );
    expect(passes(nicknameEnforceResponseSchema, enforced)).toBe(true);
  });

  it('closes an item only with the nickname the operator read', () => {
    expect(passes(nicknameReviewDismissRequestSchema, { expectedNickname: '도토리' })).toBe(true);
    expect(passes(nicknameReviewDismissRequestSchema, {})).toBe(false);
  });

  it('tells what a restore did to the live nickname', () => {
    expect(nicknameRestoreOutcomeSchema.options).toEqual([
      'RESTORED',
      'KEPT_MEMBER_CHOICE',
      'KEPT_ORIGINAL_TAKEN',
    ]);
  });
});

describe('unknown fields', () => {
  it('are refused in every request, response and row', () => {
    const cases: [string, Schema, object][] = [
      ['create', moderationTermCreateRequestSchema, create],
      ['update', moderationTermUpdateRequestSchema, update],
      ['term list query', moderationTermListQuerySchema, {}],
      ['term', moderationTermSchema, term],
      ['term list', moderationTermListResponseSchema, { terms: [term], nextPage: cursor }],
      ['write', moderationTermWriteResponseSchema, { term, recheck }],
      ['recheck', nicknameRecheckResponseSchema, { recheck }],
      ['review query', nicknameReviewListQuerySchema, {}],
      ['review list', nicknameReviewListResponseSchema, reviewList],
      ['dismiss', nicknameReviewDismissRequestSchema, { expectedNickname: '도토리' }],
      ['dismissed', nicknameReviewDismissResponseSchema, { item: openItem }],
      ['enforce', nicknameEnforceRequestSchema, enforce],
      ['enforced', nicknameEnforceResponseSchema, enforced],
    ];
    for (const [name, schema, value] of cases) {
      expect(passes(schema, value), name).toBe(true);
      expect(passes(schema, { ...value, note: 'free text' }), name).toBe(false);
    }
    const inside: [string, Schema, object][] = [
      [
        'listed term',
        moderationTermListResponseSchema,
        { terms: [{ ...term, normalizedTerm: '금칙어' }], nextPage: null },
      ],
      [
        'cursor',
        moderationTermListResponseSchema,
        { terms: [], nextPage: { ...cursor, userId: ID } },
      ],
      [
        'recheck result',
        nicknameRecheckResponseSchema,
        { recheck: { ...recheck, nicknames: ['도토리'] } },
      ],
      [
        'review item',
        nicknameReviewDismissResponseSchema,
        { item: { ...openItem, nickname: '도토리' } },
      ],
    ];
    for (const [name, schema, value] of inside) {
      expect(passes(schema, value), name).toBe(false);
    }
  });
});
