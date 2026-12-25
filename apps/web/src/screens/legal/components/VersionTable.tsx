import { formatLegalDate } from '@/screens/ui/model/legalDates';
import type { LegalVersionRow } from '../model/legalDocumentModel';
import { legalScreenCopy } from '../model/legalScreenCopy';

const rowLink =
  'inline-flex min-h-target-min items-center font-medium whitespace-nowrap text-fg-brand underline underline-offset-4 focus-visible:focus-ring';
const headCell = 'border-b border-stroke-neutral py-2 text-label font-medium text-fg-muted';
const cell = 'border-b border-stroke-subtle py-2.5 align-top';

// Every version, newest first, a table at every width (Owner 2026-12-26), numbered from the earliest, which is 1. The
// number opens that version's text and the
// last column what it changed, empty for the first version. A period breaks only between its two dates.
export function VersionTable({ rows }: { rows: LegalVersionRow[] }) {
  const { version, period, changes } = legalScreenCopy.versionListColumns;
  return (
    <table className="w-full border-collapse text-left text-body-sm">
      <thead>
        <tr>
          <th scope="col" className={`${headCell} pr-3`}>
            {version}
          </th>
          <th scope="col" className={`${headCell} pr-3`}>
            {period}
          </th>
          <th scope="col" className={`${headCell} text-right`}>
            {changes}
          </th>
        </tr>
      </thead>
      <tbody className="tabular-nums">
        {rows.map((row, index) => {
          const number = legalScreenCopy.versionNumber(rows.length - index);
          return (
            <tr key={row.versionKey}>
              <th scope="row" className={`${cell} pr-3 font-medium`}>
                <a href={row.href} className={rowLink}>
                  {number}
                </a>
              </th>
              <td className={`${cell} pr-3`}>
                <span className="flex min-h-target-min flex-wrap items-center gap-x-1">
                  {row.period.until ? (
                    <>
                      <span className="whitespace-nowrap">
                        {formatLegalDate(row.period.from)} ~
                      </span>{' '}
                      <span className="whitespace-nowrap">{formatLegalDate(row.period.until)}</span>
                    </>
                  ) : (
                    <span className="whitespace-nowrap">
                      {formatLegalDate(row.period.from)}부터
                    </span>
                  )}
                  {row.status !== 'previous' && (
                    <span className="basis-full text-label font-medium text-fg-brand md:ml-2 md:basis-auto">
                      {legalScreenCopy.versionStatusLabel[row.status]}
                    </span>
                  )}
                </span>
              </td>
              <td className={`${cell} text-right`}>
                {row.changesHref && (
                  <a
                    href={row.changesHref}
                    aria-label={`${number} ${legalScreenCopy.comparisonLinkLabel}`}
                    className={rowLink}
                  >
                    {legalScreenCopy.comparisonLinkLabel}
                  </a>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
