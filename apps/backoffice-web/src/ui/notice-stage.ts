import type { BackofficeNotice } from '@repo/shared/backoffice';

/** Where a notice stands: its stored status read with its publication times (backoffice-api README §9). */
export type NoticeStage = 'draft' | 'scheduled' | 'live' | 'ended' | 'withdrawn';

/**
 * The stage as of `now`, which the page takes from the server that drew it: it picks the badge and the actions shown.
 * The API judges every action again with the database clock; this mirrors apps/backoffice-api notices/notice-policy.ts
 * and changes with it.
 */
export function noticeStage(
  notice: Pick<BackofficeNotice, 'status' | 'publishedAt' | 'expiresAt'>,
  now: string,
): NoticeStage {
  if (notice.status === 'DRAFT') return 'draft';
  if (notice.status === 'WITHDRAWN') return 'withdrawn';
  const at = Date.parse(now);
  if (notice.publishedAt !== null && Date.parse(notice.publishedAt) > at) return 'scheduled';
  if (notice.expiresAt !== null && Date.parse(notice.expiresAt) <= at) return 'ended';
  return 'live';
}
