import { describe, expect, it } from 'vitest';
import {
  backofficeNoticeDraftCreateRequestSchema,
  backofficeNoticeDetailResponseSchema,
  backofficeNoticeDraftUpdateRequestSchema,
  backofficeNoticeListQuerySchema,
  backofficeNoticeListResponseSchema,
  backofficeNoticePublishedUpdateRequestSchema,
  backofficeNoticePublishRequestSchema,
  backofficeNoticeRevisionRequestSchema,
} from '@repo/shared/backoffice';

const start = '2026-12-24T02:00:00.000Z';
const end = '2026-12-24T04:00:00.000Z';

const content = {
  title: '서비스 안내',
  summary: '이용 안내입니다.',
  body: '공지 본문',
  severity: 'INFO',
  expiresAt: null,
  maintenanceStartsAt: null,
  maintenanceEndsAt: null,
};
const maintenance = {
  ...content,
  severity: 'MAINTENANCE',
  expiresAt: end,
  maintenanceStartsAt: start,
  maintenanceEndsAt: end,
};

const passes = (schema: { safeParse(value: unknown): { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;

describe('backoffice notice request contract', () => {
  it('a draft keeps its text limits', () => {
    const draft = { ...content, publishedAt: null };
    expect(backofficeNoticeDraftCreateRequestSchema.parse(draft)).toEqual(draft);

    for (const [field, limit] of [
      ['title', 50],
      ['summary', 240],
      ['body', 10_000],
    ] as const) {
      const at = { ...draft, [field]: 'a'.repeat(limit) };
      const over = { ...draft, [field]: 'a'.repeat(limit + 1) };
      expect([field, passes(backofficeNoticeDraftCreateRequestSchema, at)]).toEqual([field, true]);
      expect([field, passes(backofficeNoticeDraftCreateRequestSchema, over)]).toEqual([
        field,
        false,
      ]);
      expect(passes(backofficeNoticeDraftCreateRequestSchema, { ...draft, [field]: '  ' })).toBe(
        false,
      );
    }
    expect(passes(backofficeNoticeDraftCreateRequestSchema, { ...draft, severity: 'EVENT' })).toBe(
      false,
    );
    expect(
      passes(backofficeNoticeDraftCreateRequestSchema, { ...draft, relatedSeasonId: null }),
    ).toBe(false);
    expect(passes(backofficeNoticeDraftCreateRequestSchema, content)).toBe(false);
  });

  it('a maintenance notice and only a maintenance notice has both maintenance times', () => {
    const draft = { ...maintenance, publishedAt: null };
    const cases: [string, unknown, boolean][] = [
      ['both times', draft, true],
      ['no start', { ...draft, maintenanceStartsAt: null }, false],
      ['no end', { ...draft, maintenanceEndsAt: null }, false],
      ['neither', { ...draft, maintenanceStartsAt: null, maintenanceEndsAt: null }, false],
      ['same time', { ...draft, maintenanceEndsAt: start }, false],
      ['end first', { ...draft, maintenanceStartsAt: end, maintenanceEndsAt: start }, false],
      ['times on INFO', { ...draft, severity: 'INFO' }, false],
      [
        'one time on WARNING',
        { ...draft, severity: 'WARNING', maintenanceEndsAt: null, expiresAt: null },
        false,
      ],
      // 11:30 in Korea is 02:30 UTC, so the text order and the time order differ.
      ['offset times', { ...draft, maintenanceStartsAt: '2026-12-24T11:30:00+09:00' }, true],
    ];
    for (const [name, input, expected] of cases) {
      expect([name, passes(backofficeNoticeDraftCreateRequestSchema, input)]).toEqual([
        name,
        expected,
      ]);
    }
  });

  it('the end is after the planned start', () => {
    const draft = { ...content, publishedAt: start };
    expect(passes(backofficeNoticeDraftCreateRequestSchema, draft)).toBe(true);
    expect(passes(backofficeNoticeDraftCreateRequestSchema, { ...draft, expiresAt: end })).toBe(
      true,
    );
    expect(passes(backofficeNoticeDraftCreateRequestSchema, { ...draft, expiresAt: start })).toBe(
      false,
    );
    expect(
      passes(backofficeNoticeDraftCreateRequestSchema, {
        ...draft,
        publishedAt: end,
        expiresAt: start,
      }),
    ).toBe(false);
  });

  it('a changed draft and a changed published notice take a title of 50 characters', () => {
    const titled = (length: number) => ({ ...content, title: 'a'.repeat(length), revision: 3 });
    for (const [length, expected] of [
      [50, true],
      [51, false],
    ] as const) {
      expect(
        passes(backofficeNoticeDraftUpdateRequestSchema, { ...titled(length), publishedAt: null }),
      ).toBe(expected);
      expect(passes(backofficeNoticePublishedUpdateRequestSchema, titled(length))).toBe(expected);
    }
  });

  it('every write to an existing notice names the revision the operator read', () => {
    const draftUpdate = { ...maintenance, publishedAt: null, revision: 3 };
    expect(backofficeNoticeDraftUpdateRequestSchema.parse(draftUpdate)).toEqual(draftUpdate);
    const publishedUpdate = { ...content, revision: 3 };
    expect(backofficeNoticePublishedUpdateRequestSchema.parse(publishedUpdate)).toEqual(
      publishedUpdate,
    );
    expect(backofficeNoticeRevisionRequestSchema.parse({ revision: 1 })).toEqual({ revision: 1 });
    for (const publishedAt of [null, start]) {
      expect(backofficeNoticePublishRequestSchema.parse({ revision: 3, publishedAt })).toEqual({
        revision: 3,
        publishedAt,
      });
    }

    const rejected: [string, { safeParse(value: unknown): { success: boolean } }, unknown][] = [
      ['draft', backofficeNoticeDraftUpdateRequestSchema, { ...content, publishedAt: null }],
      ['published', backofficeNoticePublishedUpdateRequestSchema, content],
      [
        'published start',
        backofficeNoticePublishedUpdateRequestSchema,
        { ...publishedUpdate, publishedAt: start },
      ],
      [
        'published maintenance',
        backofficeNoticePublishedUpdateRequestSchema,
        { ...publishedUpdate, severity: 'MAINTENANCE' },
      ],
      [
        'draft maintenance',
        backofficeNoticeDraftUpdateRequestSchema,
        { ...draftUpdate, maintenanceEndsAt: null },
      ],
      ['publish', backofficeNoticePublishRequestSchema, { publishedAt: null }],
      ['publish start', backofficeNoticePublishRequestSchema, { revision: 3 }],
      ['revision 0', backofficeNoticeRevisionRequestSchema, { revision: 0 }],
      ['revision text', backofficeNoticeRevisionRequestSchema, { revision: '1' }],
    ];
    for (const [name, schema, input] of rejected) {
      expect([name, passes(schema, input)]).toEqual([name, false]);
    }
  });

  it('lists by state and severity a page at a time', () => {
    expect(backofficeNoticeListQuerySchema.parse({})).toEqual({ limit: 50 });
    const query = { status: 'WITHDRAWN', severity: 'CRITICAL', cursor: 'next', limit: '100' };
    expect(backofficeNoticeListQuerySchema.parse(query)).toEqual({ ...query, limit: 100 });
    for (const rejected of [
      { status: 'SCHEDULED' },
      { limit: '101' },
      { limit: '0' },
      { q: 'a' },
    ]) {
      expect(passes(backofficeNoticeListQuerySchema, rejected)).toBe(false);
    }
  });
});

describe('backoffice notice response contract', () => {
  const { body, ...listed } = content;
  const row = {
    ...listed,
    id: 'notice-1',
    status: 'PUBLISHED',
    revision: 2,
    publishedAt: start,
    withdrawnAt: null,
    createdByName: '운영자',
    updatedByName: null,
    createdAt: start,
    updatedAt: end,
  };
  const pageInfo = { hasNextPage: false, nextCursor: null };

  it('the list has no body and the detail has it', () => {
    expect(backofficeNoticeListResponseSchema.parse({ items: [row], pageInfo })).toEqual({
      items: [row],
      pageInfo,
    });
    expect(
      passes(backofficeNoticeListResponseSchema, { items: [{ ...row, body }], pageInfo }),
    ).toBe(false);
    expect(backofficeNoticeDetailResponseSchema.parse({ notice: { ...row, body } })).toEqual({
      notice: { ...row, body },
    });
    expect(passes(backofficeNoticeDetailResponseSchema, { notice: row })).toBe(false);
  });

  it('reads an older title that is longer than one written now', () => {
    const older = { ...row, title: 'a'.repeat(120) };
    expect(passes(backofficeNoticeListResponseSchema, { items: [older], pageInfo })).toBe(true);
    expect(passes(backofficeNoticeDetailResponseSchema, { notice: { ...older, body } })).toBe(true);
  });

  it('names the operators only and accepts a draft without a start', () => {
    const draft = { ...row, body, status: 'DRAFT', publishedAt: null, createdByName: null };
    expect(passes(backofficeNoticeDetailResponseSchema, { notice: draft })).toBe(true);
    for (const extra of [{ createdByAdminId: 'admin-1' }, { createdByEmail: 'a@b.c' }]) {
      expect(passes(backofficeNoticeDetailResponseSchema, { notice: { ...draft, ...extra } })).toBe(
        false,
      );
    }
  });
});
