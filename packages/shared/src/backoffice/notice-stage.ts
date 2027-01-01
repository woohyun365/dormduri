import type { BackofficeNoticeStatus } from './notices.js';

/** Where a notice stands at a moment: its stored status read with its publication window. */
export type NoticeStage = 'draft' | 'scheduled' | 'live' | 'ended' | 'withdrawn';

/** A moment as the API's database gives it or as a response carries it. Texts may carry different offsets. */
export type NoticeInstant = Date | string;

export interface NoticeWindow {
  readonly status: BackofficeNoticeStatus;
  readonly publishedAt: NoticeInstant | null;
  readonly expiresAt: NoticeInstant | null;
}

const isAfter = (later: NoticeInstant, earlier: NoticeInstant) =>
  new Date(later).getTime() > new Date(earlier).getTime();

/**
 * The start belongs to the window and the end does not, as members read it (docs/policies/notification-inbox.md, Global
 * notice). The backoffice API decides with the database clock. The backoffice screens read the same rules with the time
 * of the server that drew them, to show the stage and check times before sending.
 */
export function noticeStage(notice: NoticeWindow, now: NoticeInstant): NoticeStage {
  if (notice.status === 'DRAFT') return 'draft';
  if (notice.status === 'WITHDRAWN') return 'withdrawn';
  if (notice.publishedAt !== null && isAfter(notice.publishedAt, now)) return 'scheduled';
  if (notice.expiresAt !== null && !isAfter(notice.expiresAt, now)) return 'ended';
  return 'live';
}

/**
 * Why a draft cannot be published with these times, or null when it can: a planned start is ahead of now (none means
 * now), and an end comes after the start.
 */
export function publicationTimesProblem(
  planned: NoticeInstant | null,
  expiresAt: NoticeInstant | null,
  now: NoticeInstant,
): 'START_PASSED' | 'END_NOT_AFTER_START' | null {
  if (planned !== null && !isAfter(planned, now)) return 'START_PASSED';
  return expiresAt !== null && !isAfter(expiresAt, planned ?? now) ? 'END_NOT_AFTER_START' : null;
}

/**
 * Why a scheduled or live notice cannot take this end, or null when it can: the notice keeps its start, and a new end is
 * ahead of now and after that start.
 */
export function newEndProblem(
  publishedAt: NoticeInstant | null,
  expiresAt: NoticeInstant | null,
  now: NoticeInstant,
): 'END_PASSED' | 'END_NOT_AFTER_START' | null {
  if (expiresAt === null) return null;
  if (!isAfter(expiresAt, now)) return 'END_PASSED';
  return publishedAt !== null && !isAfter(expiresAt, publishedAt) ? 'END_NOT_AFTER_START' : null;
}
