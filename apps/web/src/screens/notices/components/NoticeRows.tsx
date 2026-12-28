import type { NoticeSeverity } from '@repo/shared/notices';
import Link from 'next/link';
import { StatusWord } from '@/screens/ui/feedback';
import { PaneList, PaneRow } from '@/screens/ui/list';
import { noticePath } from '@/screens/ui/model/servicePaths';
import { serviceRoute } from '@/screens/ui/nav';
import { noticeSeverityLabels, noticesCopy } from '../model/noticeCopy';
import { byMonth, noticeTone, type ListedNotice } from '../model/noticeRows';

/** A notice's kind in its tone and the day it was published, in the list and over its text. */
export function KindAndDay({
  severity,
  publishedAt,
}: {
  severity: NoticeSeverity;
  publishedAt: string;
}) {
  return (
    <span className="text-body-sm text-fg-muted">
      <StatusWord tone={noticeTone(severity)}>{noticeSeverityLabels[severity]}</StatusWord>
      {` · ${publishedAt}`}
    </span>
  );
}

// The notices under the months they were published in (Owner 2026-12-28), a line between two of them and no box. A row
// opens its notice.
export function NoticeRows({ rows }: { rows: readonly ListedNotice[] }) {
  return byMonth(rows).map(({ month, rows: listed }) => (
    <section key={month} className="flex flex-col gap-2">
      <h2 className="text-title-3 font-bold">{month}</h2>
      <ul aria-label={month} className="flex flex-col">
        {listed.map((row) => (
          <li key={row.id} className="border-b border-stroke-subtle">
            <Link
              href={serviceRoute(noticePath(row.id))}
              className="flex flex-col gap-1 rounded-control py-4.5 break-keep focus-visible:focus-ring"
            >
              <KindAndDay severity={row.severity} publishedAt={row.publishedAt} />
              <span className="text-body font-bold wrap-anywhere">{row.title}</span>
              <span className="text-body-sm wrap-anywhere text-fg-muted">{row.summary}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  ));
}

/** The notices beside an open one, from 2xl: the open one's row is marked. */
export function NoticePaneRows({
  rows,
  currentId,
}: {
  rows: readonly ListedNotice[];
  currentId?: string;
}) {
  return (
    <PaneList label={noticesCopy.title}>
      {rows.map((row) => (
        <PaneRow
          key={row.id}
          href={serviceRoute(noticePath(row.id))}
          current={row.id === currentId}
          title={row.title}
          note={<KindAndDay severity={row.severity} publishedAt={row.publishedAt} />}
        />
      ))}
    </PaneList>
  );
}
