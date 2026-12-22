import type { BackofficeNoticeStatus } from '@repo/shared/backoffice';

/** Where a notice stands at a moment: its stored state read with its publication window. */
export type NoticeStage = 'draft' | 'scheduled' | 'live' | 'ended' | 'withdrawn';

export interface NoticeWindow {
  readonly status: BackofficeNoticeStatus;
  readonly publishedAt: Date | null;
  readonly expiresAt: Date | null;
}

/**
 * The start belongs to the window and the end does not, as members read it (notification-inbox.md, Global notice). The
 * backoffice screens keep a copy of these rules to show the stage and check times before sending
 * (apps/backoffice-web ui/notice-stage.ts, screens/notices/notice-form.ts); change both together. This one decides.
 */
export function noticeStage(notice: NoticeWindow, now: Date): NoticeStage {
  if (notice.status === 'DRAFT') return 'draft';
  if (notice.status === 'WITHDRAWN') return 'withdrawn';
  if (notice.publishedAt !== null && notice.publishedAt > now) return 'scheduled';
  if (notice.expiresAt !== null && notice.expiresAt <= now) return 'ended';
  return 'live';
}

/**
 * The start a publish request gives a notice, or null when its times are refused: a planned start is ahead of now (none
 * means now), and an end comes after the start.
 */
export function publicationStart(
  planned: Date | null,
  expiresAt: Date | null,
  now: Date,
): Date | null {
  if (planned !== null && planned <= now) return null;
  const start = planned ?? now;
  return expiresAt !== null && expiresAt <= start ? null : start;
}

/** A scheduled or live notice keeps its start; a new end is still ahead and after that start. */
export function acceptsNewEnd(
  publishedAt: Date | null,
  expiresAt: Date | null,
  now: Date,
): boolean {
  if (expiresAt === null) return true;
  return expiresAt > now && (publishedAt === null || expiresAt > publishedAt);
}
