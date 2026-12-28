import Link from 'next/link';
import { Bar, Skeleton } from '@/screens/ui/feedback';
import { activityCopy } from '@/screens/ui/model/activityCopy';
import { noticePath, servicePaths } from '@/screens/ui/model/servicePaths';
import { serviceRoute } from '@/screens/ui/nav';
import { arrivalCopy } from '../model/arrivalCopy';

/** A notice as the arrival screen names it: its title and the label of the day it was published. */
export type LatestNotice = {
  readonly id: string;
  readonly title: string;
  readonly publishedAt: string;
};

const SHOWN = 3;
const row = 'flex items-center gap-4 py-4 text-body font-medium';

// The newest notices, each opening its own page, and the way to all of them, which stays when there is none to show or
// they could not be read: the arrival screen is the one way in to the notices (Owner 2026-12-28).
export function LatestNotices({ notices }: { notices?: readonly LatestNotice[] | null }) {
  return (
    <section aria-label={arrivalCopy.latestNotices}>
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-title-3 font-bold">{activityCopy.notices}</h2>
        <Link
          href={serviceRoute(servicePaths.notices)}
          aria-label={arrivalCopy.allNotices}
          className="-mr-2 inline-flex min-h-target-primary items-center rounded-control px-2 text-body-sm font-bold text-fg-muted focus-visible:focus-ring"
        >
          {arrivalCopy.all}
        </Link>
      </div>
      {notices === null ? (
        <Skeleton className="divide-y divide-stroke-subtle">
          {Array.from({ length: SHOWN }, (_, index) => (
            <div key={index} className={row}>
              <span className="flex-1">
                <Bar className="w-40" />
              </span>
              <Bar className="w-16" />
            </div>
          ))}
        </Skeleton>
      ) : notices && notices.length > 0 ? (
        <ul className="divide-y divide-stroke-subtle">
          {notices.slice(0, SHOWN).map((notice) => (
            <li key={notice.id}>
              <Link
                href={serviceRoute(noticePath(notice.id))}
                className={`${row} rounded-control focus-visible:focus-ring`}
              >
                <span className="min-w-0 flex-1 wrap-anywhere">{notice.title}</span>
                <span className="shrink-0 text-body-sm font-normal text-fg-muted">
                  {notice.publishedAt}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
