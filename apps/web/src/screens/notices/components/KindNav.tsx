import type { NoticeSeverity } from '@repo/shared/notices';
import Link from 'next/link';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { serviceRoute } from '@/screens/ui/nav';
import { noticeSeverityLabels, noticesCopy } from '../model/noticeCopy';
import { noticeSeverities } from '../model/noticeRows';

// The notice kinds as links over the list, the kind shown marked as the current page with a line under its word. The list contract filters by kind.
// Another kind takes this entry of the history, so going back leaves the notices at once (Owner 2026-12-26).
export function KindNav({ current = null }: { current?: NoticeSeverity | null }) {
  const items: readonly (NoticeSeverity | null)[] = [null, ...noticeSeverities];
  return (
    <nav aria-label={noticesCopy.kindsName}>
      <ul className="flex flex-wrap gap-x-5 border-b border-stroke-subtle sm:gap-x-6.5">
        {items.map((severity) => {
          const here = current === severity;
          const href =
            severity === null
              ? servicePaths.notices
              : `${servicePaths.notices}?severity=${severity}`;
          return (
            <li key={severity ?? 'all'}>
              <Link
                href={serviceRoute(href)}
                replace
                aria-current={here ? 'page' : undefined}
                className={`-mb-px inline-flex min-h-target-primary items-center border-b-2 text-body-sm focus-visible:focus-ring ${
                  here
                    ? 'border-fg-neutral font-bold text-fg-neutral'
                    : 'border-transparent font-medium text-fg-muted hover:text-fg-neutral'
                }`}
              >
                {severity === null ? noticesCopy.all : noticeSeverityLabels[severity]}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
