import { describe, expect, it } from 'vitest';
import {
  createGlobalNoticeDismissalRequestSchema,
  GLOBAL_NOTICE_BANNER_LIMIT,
  globalNoticeBannerResponseSchema,
  globalNoticeDetailResponseSchema,
  globalNoticeDismissalListResponseSchema,
  globalNoticeListResponseSchema,
  globalNoticeSchema,
  listGlobalNoticesQuerySchema,
  noticeSeveritySchema,
} from '@repo/shared/notices';

const iso = '2026-07-03T00:00:00.000Z';

const preview = {
  id: 'notice-1',
  title: '운영 안내',
  summary: '서비스 점검 안내입니다.',
  severity: 'INFO',
  publishedAt: iso,
  expiresAt: null,
  maintenanceStartsAt: null,
  maintenanceEndsAt: null,
  createdAt: iso,
  updatedAt: iso,
};

describe('global notice shared/API contract', () => {
  it('severity와 list query를 allowlist로 고정한다', () => {
    expect(noticeSeveritySchema.options).toEqual(['INFO', 'WARNING', 'CRITICAL', 'MAINTENANCE']);
    expect(listGlobalNoticesQuerySchema.parse({ limit: '3', severity: 'WARNING' })).toEqual({
      limit: 3,
      severity: 'WARNING',
    });
    expect(listGlobalNoticesQuerySchema.parse({})).toEqual({ limit: 3 });
    expect(listGlobalNoticesQuerySchema.safeParse({ limit: 100 }).success).toBe(false);
    expect(listGlobalNoticesQuerySchema.safeParse({ unsupported: true }).success).toBe(false);
    expect(listGlobalNoticesQuerySchema.safeParse({ severity: 'PROMOTION' }).success).toBe(false);
  });

  it('list response는 preview 필드만 허용하고 body를 detail contract로 분리한다', () => {
    expect(
      globalNoticeListResponseSchema.parse({
        items: [preview],
        pageInfo: { hasNextPage: false, nextCursor: null },
      }),
    ).toEqual({ items: [preview], pageInfo: { hasNextPage: false, nextCursor: null } });

    expect(
      globalNoticeListResponseSchema.safeParse({
        items: [{ ...preview, body: '목록에 노출하면 안 되는 공지 본문' }],
        pageInfo: { hasNextPage: false, nextCursor: null },
      }).success,
    ).toBe(false);

    expect(globalNoticeSchema.parse({ ...preview, body: '상세 본문' })).toEqual({
      ...preview,
      body: '상세 본문',
    });
    expect(
      globalNoticeDetailResponseSchema.parse({ notice: { ...preview, body: '상세 본문' } }),
    ).toEqual({
      notice: { ...preview, body: '상세 본문' },
    });
  });

  it('시즌 칸이 있거나 점검 시각 칸이 빠진 응답은 거절하고, 점검 시각이나 null이 있는 응답만 받는다', () => {
    const maintenance = {
      ...preview,
      severity: 'MAINTENANCE',
      maintenanceStartsAt: '2026-07-04T02:00:00.000Z',
      maintenanceEndsAt: '2026-07-04T04:00:00.000Z',
    };

    for (const item of [preview, maintenance]) {
      expect(
        globalNoticeListResponseSchema.parse({
          items: [item],
          pageInfo: { hasNextPage: false, nextCursor: null },
        }).items,
      ).toEqual([item]);
      expect(
        globalNoticeDetailResponseSchema.parse({ notice: { ...item, body: '본문' } }).notice,
      ).toEqual({ ...item, body: '본문' });
    }
    const { maintenanceStartsAt: _start, ...withoutStart } = maintenance;
    const { maintenanceEndsAt: _end, ...withoutEnd } = preview;
    for (const rejected of [
      { ...preview, relatedSeasonId: null },
      withoutStart,
      withoutEnd,
      { ...maintenance, maintenanceStartsAt: '내일 새벽' },
    ]) {
      expect(
        globalNoticeListResponseSchema.safeParse({
          items: [rejected],
          pageInfo: { hasNextPage: false, nextCursor: null },
        }).success,
      ).toBe(false);
      expect(
        globalNoticeDetailResponseSchema.safeParse({ notice: { ...rejected, body: '본문' } })
          .success,
      ).toBe(false);
    }
    expect(listGlobalNoticesQuerySchema.safeParse({ relatedSeasonId: 'season-1' }).success).toBe(
      false,
    );
  });

  it('띠 묶음은 INFO 밖의 미리보기만 상한까지 담는다', () => {
    const items = Array.from({ length: GLOBAL_NOTICE_BANNER_LIMIT }, (_, index) => ({
      ...preview,
      id: `notice-${index}`,
      severity: 'CRITICAL',
    }));

    expect(globalNoticeBannerResponseSchema.parse({ items })).toEqual({ items });
    expect(globalNoticeBannerResponseSchema.parse({ items: [] })).toEqual({ items: [] });
    for (const rejected of [
      [...items, { ...preview, id: 'one-more', severity: 'WARNING' }],
      [preview],
      [{ ...preview, severity: 'WARNING', body: '본문' }],
    ]) {
      expect(globalNoticeBannerResponseSchema.safeParse({ items: rejected }).success).toBe(false);
    }
  });

  it('닫기 기록은 공지 id만 읽고 쓴다', () => {
    expect(createGlobalNoticeDismissalRequestSchema.parse({ noticeId: 'notice-1' })).toEqual({
      noticeId: 'notice-1',
    });
    for (const rejected of [{}, { noticeId: '' }, { noticeId: 'notice-1', userId: 'user-1' }]) {
      expect(createGlobalNoticeDismissalRequestSchema.safeParse(rejected).success).toBe(false);
    }

    const list = { noticeIds: ['notice-1', 'notice-2'] };
    expect(globalNoticeDismissalListResponseSchema.parse(list)).toEqual(list);
    for (const rejected of [
      { noticeIds: ['notice-1', 'notice-1'] },
      { ...list, dismissedAt: iso },
    ]) {
      expect(globalNoticeDismissalListResponseSchema.safeParse(rejected).success).toBe(false);
    }
  });
});
