import { ChevronRight } from 'lucide-react';
import { legalVersionHref } from '@/screens/ui/model/legalAddress';
import { formatLegalDate } from '@/screens/ui/model/legalDates';
import { revisionNoticeCopy, type RevisionLine } from '@/screens/ui/model/revisionNotices';

// The revision line on top of a page: one full-width band, a line per public document with a
// version announced and not yet in force; without one there is no band. The landing puts it above its sticky
// header and the arrival screen above the account bar; `inner` lines the words up with the header under it.
// It scrolls away. Each line looks as the notice band does (Owner PC9-Q61): the whole line is the link, on a phone with
// its label over the sentence. There the arrows stand at the right end, one under the other and over the close button of
// the notice band (Owner 2026-12-30). The links are plain anchors: the legal page is a new document, as from the footer.
// The privacy line names the policy by law and is bold, as in the footer (docs/policies/legal-basis.md LB-R1).
export function RevisionNoticeBand({
  lines,
  inner,
}: {
  lines: readonly RevisionLine[];
  /** The width and side spacing of the lines, those of the header under the band. */
  inner: string;
}) {
  if (lines.length === 0) return null;
  return (
    <aside
      aria-label={revisionNoticeCopy.regionLabel}
      data-spacing="steady"
      className="border-b border-stroke-subtle bg-layer-default"
    >
      <div className={`${inner} flex flex-col`}>
        {lines.map((line) => (
          <a
            key={line.kind}
            href={legalVersionHref(line.kind, {
              versionKey: line.versionKey,
              status: 'scheduled',
            })}
            className={`flex min-h-14 items-center gap-1.5 rounded-control py-2 break-keep focus-visible:focus-ring md:min-h-target-primary md:gap-3 ${
              line.kind === 'PRIVACY_POLICY' ? 'font-bold' : 'font-medium'
            }`}
          >
            <span className="flex min-w-0 flex-col md:flex-row md:items-baseline md:gap-x-3">
              <span className="shrink-0 text-label font-bold text-fg-muted">
                {revisionNoticeCopy.regionLabel}
              </span>{' '}
              <span className="text-body-sm">
                {revisionNoticeCopy.line(
                  formatLegalDate(line.appliesFrom),
                  revisionNoticeCopy.names[line.kind],
                )}
              </span>
            </span>
            <ChevronRight
              aria-hidden="true"
              className="size-4 shrink-0 text-fg-subtle-large max-md:ml-auto"
            />
          </a>
        ))}
      </div>
    </aside>
  );
}
