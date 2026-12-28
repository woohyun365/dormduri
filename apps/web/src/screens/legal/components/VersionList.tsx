import { ChevronRight } from 'lucide-react';
import { formatLegalDate } from '@/screens/ui/model/legalDates';
import type { LegalVersionRow } from '../model/legalDocumentModel';
import { legalScreenCopy } from '../model/legalScreenCopy';

// Every version, newest first: when it applies on the left and what it changed on the right, one under the other on a
// phone (Owner 2026-12-28). A row is one link, named by its date and opening the top of that version, where all its
// changes are; the comparison with the version before is one step further, on that page.
export function VersionList({ rows }: { rows: LegalVersionRow[] }) {
  return (
    <ul className="mt-10 divide-y divide-stroke-subtle border-t border-b border-t-fg-neutral border-b-stroke-subtle">
      {rows.map((row) => (
        <li
          key={row.versionKey}
          className="group/version relative py-6 pr-10 has-focus-visible:focus-ring md:flex md:gap-8"
        >
          <div className="md:w-55 md:shrink-0">
            <a
              href={row.versionHref}
              className="text-body-lg font-bold group-hover/version:text-fg-brand after:absolute after:inset-0 focus-visible:outline-none"
            >
              {legalScreenCopy.effectiveOn(formatLegalDate(row.versionKey))}
            </a>
            <VersionFacts row={row} />
          </div>
          <div className="mt-3 min-w-0 space-y-1.5 text-body break-keep wrap-anywhere md:mt-0.5">
            {row.changes.shown.map((change, index) => (
              // A summary may repeat a sentence; its place in the text keeps each apart.
              <p key={index}>{change}</p>
            ))}
            {row.changes.more > 0 && (
              <p className="text-body-sm text-fg-muted">
                {legalScreenCopy.moreChanges(row.changes.more)}
              </p>
            )}
          </div>
          <ChevronRight
            aria-hidden="true"
            className="absolute top-7 right-0 size-5 text-fg-muted print:hidden"
          />
        </li>
      ))}
    </ul>
  );
}

// '6판 · 2026년 12월 27일까지': its number, whether it is the one that applies now or an announced one, and its last day.
function VersionFacts({ row: { number, status, period } }: { row: LegalVersionRow }) {
  return (
    <p className="mt-1 text-body-sm text-fg-muted">
      {legalScreenCopy.versionNumber(number)}
      {status !== 'previous' && (
        <>
          {' · '}
          <span className="font-medium text-fg-brand">
            {legalScreenCopy.versionStatusLabel[status]}
          </span>
        </>
      )}
      {period.until && (
        <>
          {' · '}
          <span className="whitespace-nowrap">
            {legalScreenCopy.appliesUntil(formatLegalDate(period.until))}
          </span>
        </>
      )}
    </p>
  );
}
