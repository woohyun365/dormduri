import { noticeSeveritySchema, type NoticeSeverity } from '@repo/shared/notices';

// A notice as the notice pages draw it: the public notice API's answers (packages/shared notices contract) with the
// dates already made into labels (noticeAnswers.ts).
export type NoticeRow = {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly severity: NoticeSeverity;
  /** The label of the day it was published. */
  readonly publishedAt: string;
  /** The label of the maintenance's start and end; none outside a maintenance notice. */
  readonly maintenance: string | null;
};

export type NoticeDetail = NoticeRow & {
  readonly body: string;
  /** The label of the last change after it was published. */
  readonly updatedAt: string | null;
};

/** A notice of the window with its text, or null when it could not be read. */
export type WindowNotice = NoticeRow & { readonly body: string | null };

/** A notice in the list, under the month it was published in. */
export type ListedNotice = NoticeRow & {
  /** The label of that month, always with its year. */
  readonly month: string;
};

/** The notices, a page at a time (the list contract's cursor). */
export type NoticePage = {
  readonly rows: readonly ListedNotice[];
  readonly hasMore: boolean;
};

/** The listed notices under their months, in the order the service gives them. */
export function byMonth(
  rows: readonly ListedNotice[],
): readonly { readonly month: string; readonly rows: readonly ListedNotice[] }[] {
  const months = new Map<string, ListedNotice[]>();
  for (const row of rows) {
    const listed = months.get(row.month);
    if (listed) listed.push(row);
    else months.set(row.month, [row]);
  }
  return [...months].map(([month, listed]) => ({ month, rows: listed }));
}

/** The kinds in the order of the links over the list. */
export const noticeSeverities = noticeSeveritySchema.options;

/** The kind in the list's address; anything the contract does not have reads as every kind. */
export function readSeverity(value: unknown): NoticeSeverity | null {
  const read = noticeSeveritySchema.safeParse(value);
  return read.success ? read.data : null;
}

export type NoticeTone = 'neutral' | 'caution' | 'danger';

export function noticeTone(severity: NoticeSeverity): NoticeTone {
  if (severity === 'CRITICAL') return 'danger';
  if (severity === 'INFO') return 'neutral';
  return 'caution';
}

// Where a notice shows besides the list (Notices plan D-NC2): a critical one opens a window once and then stays in the
// band, a maintenance or a warning stands in the band under the bar, a plain one is only in the list. One band at a time
// (the most pressing, the newest within a kind as the answer orders them), with a link to the rest.
const bandOrder: Record<NoticeSeverity, number> = {
  CRITICAL: 0,
  MAINTENANCE: 1,
  WARNING: 2,
  INFO: 3,
};

/** The notices of the band, the most pressing first, without the plain ones. */
export function bandNotices(rows: readonly NoticeRow[]): readonly NoticeRow[] {
  return rows
    .filter((row) => row.severity !== 'INFO')
    .toSorted((a, b) => bandOrder[a.severity] - bandOrder[b.severity]);
}

/** The notices of the window: the critical ones the member has not set aside. */
export function windowNotices(
  rows: readonly NoticeRow[],
  setAside: ReadonlySet<string> = new Set(),
): readonly NoticeRow[] {
  return rows.filter((row) => row.severity === 'CRITICAL' && !setAside.has(row.id));
}
