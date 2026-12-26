import type {
  GlobalNotice,
  GlobalNoticeBannerResponse,
  GlobalNoticeDetailResponse,
  GlobalNoticeListResponse,
  GlobalNoticePreview,
} from '@repo/shared/notices';
import type { GlobalNoticeRecord } from '../repositories/global-notice.repository.js';

function toGlobalNoticePreview(record: GlobalNoticeRecord): GlobalNoticePreview {
  return {
    id: record.id,
    title: record.title,
    summary: record.summary,
    severity: record.severity,
    publishedAt: record.publishedAt.toISOString(),
    expiresAt: record.expiresAt?.toISOString() ?? null,
    maintenanceStartsAt: record.maintenanceStartsAt?.toISOString() ?? null,
    maintenanceEndsAt: record.maintenanceEndsAt?.toISOString() ?? null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function toGlobalNotice(record: GlobalNoticeRecord): GlobalNotice {
  return {
    ...toGlobalNoticePreview(record),
    body: record.body,
  };
}

export function toGlobalNoticeListResponse(input: {
  records: readonly GlobalNoticeRecord[];
  limit: number;
  nextCursor: string | null;
}): GlobalNoticeListResponse {
  const visibleRecords = input.records.slice(0, input.limit);
  return {
    items: visibleRecords.map(toGlobalNoticePreview),
    pageInfo: {
      hasNextPage: input.records.length > input.limit,
      nextCursor: input.nextCursor,
    },
  };
}

export function toGlobalNoticeBannerResponse(
  records: readonly GlobalNoticeRecord[],
): GlobalNoticeBannerResponse {
  return { items: records.map(toGlobalNoticePreview) };
}

export function toGlobalNoticeDetailResponse(
  record: GlobalNoticeRecord,
): GlobalNoticeDetailResponse {
  return { notice: toGlobalNotice(record) };
}
