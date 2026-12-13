import { legalVersionHref } from '@/screens/ui/model/legalAddress';
import { formatLegalDate } from '@/screens/ui/model/legalDates';
import { revisionNoticeCopy, type RevisionLine } from '@/screens/ui/model/revisionNotices';

// The revision line on top of a page (D-LU17, D-LU18): one full-width band, a line per public document with a
// version announced and not yet in force; without one there is no band. The landing puts it above its sticky
// header and the arrival screen above the account bar; `inner` lines the words up with the page's own column.
// It scrolls away. The links are plain anchors: the legal page is a new document, as from the footer. Below md
// the link takes its own line; from md it follows the sentence with a gap. It never breaks inside (Owner
// 2026-11-26). The privacy line names the policy by law and its link is bold, as in the footer
// (docs/policies/legal-basis.md LB-R1).
export function RevisionNoticeBand({
  lines,
  inner,
}: {
  lines: readonly RevisionLine[];
  /** The width and side spacing of the lines, the page column's. */
  inner: string;
}) {
  if (lines.length === 0) return null;
  return (
    <aside
      aria-label={revisionNoticeCopy.regionLabel}
      className="border-b border-stroke-subtle bg-layer-default text-body-sm"
    >
      <div className={`${inner} flex flex-col gap-2 py-2 md:gap-1`}>
        {lines.map((line) => {
          const name = revisionNoticeCopy.names[line.kind];
          return (
            <p
              key={line.kind}
              className="flex flex-col items-start break-keep md:flex-row md:flex-wrap md:items-baseline md:gap-x-3"
            >
              <span>{revisionNoticeCopy.line(formatLegalDate(line.appliesFrom), name)}</span>{' '}
              <a
                href={legalVersionHref(line.kind, {
                  versionKey: line.versionKey,
                  status: 'scheduled',
                })}
                className={`whitespace-nowrap underline underline-offset-4 focus-visible:focus-ring ${
                  line.kind === 'PRIVACY_POLICY' ? 'font-bold' : 'font-medium'
                }`}
              >
                {revisionNoticeCopy.linkLabel(name)}
              </a>
            </p>
          );
        })}
      </div>
    </aside>
  );
}
