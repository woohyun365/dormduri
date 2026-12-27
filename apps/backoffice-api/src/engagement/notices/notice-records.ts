import type { Prisma } from '@repo/database/client';
import type { BackofficeNotice, BackofficeNoticeDetailResponse } from '@repo/shared/backoffice';

/** The list leaves the body out (`backofficeNoticeSchema`). */
export const NOTICE_SELECT = {
  id: true,
  title: true,
  summary: true,
  severity: true,
  status: true,
  revision: true,
  publishedAt: true,
  expiresAt: true,
  maintenanceStartsAt: true,
  maintenanceEndsAt: true,
  withdrawnAt: true,
  createdAt: true,
  updatedAt: true,
  createdByAdmin: { select: { displayName: true } },
  updatedByAdmin: { select: { displayName: true } },
} satisfies Prisma.GlobalNoticeSelect;

export const NOTICE_DETAIL_SELECT = {
  ...NOTICE_SELECT,
  body: true,
} satisfies Prisma.GlobalNoticeSelect;

export type NoticeRow = Prisma.GlobalNoticeGetPayload<{ select: typeof NOTICE_SELECT }>;
export type NoticeDetailRow = Prisma.GlobalNoticeGetPayload<{
  select: typeof NOTICE_DETAIL_SELECT;
}>;

/** The columns a draft save and a published update both write. */
interface NoticeContentInput {
  readonly title: string;
  readonly summary: string;
  readonly body: string;
  readonly severity: BackofficeNotice['severity'];
  readonly expiresAt: string | null;
  readonly maintenanceStartsAt: string | null;
  readonly maintenanceEndsAt: string | null;
}

export const toDate = (value: string | null): Date | null =>
  value === null ? null : new Date(value);
const toIso = (value: Date | null): string | null => value?.toISOString() ?? null;

export function noticeContentColumns(input: NoticeContentInput) {
  return {
    title: input.title,
    summary: input.summary,
    body: input.body,
    severity: input.severity,
    expiresAt: toDate(input.expiresAt),
    maintenanceStartsAt: toDate(input.maintenanceStartsAt),
    maintenanceEndsAt: toDate(input.maintenanceEndsAt),
  };
}

export function serializeNotice(row: NoticeRow): BackofficeNotice {
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    severity: row.severity,
    status: row.status,
    revision: row.revision,
    publishedAt: toIso(row.publishedAt),
    expiresAt: toIso(row.expiresAt),
    maintenanceStartsAt: toIso(row.maintenanceStartsAt),
    maintenanceEndsAt: toIso(row.maintenanceEndsAt),
    withdrawnAt: toIso(row.withdrawnAt),
    createdByName: row.createdByAdmin?.displayName ?? null,
    updatedByName: row.updatedByAdmin?.displayName ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeNoticeDetail(row: NoticeDetailRow): BackofficeNoticeDetailResponse {
  return { notice: { ...serializeNotice(row), body: row.body } };
}
