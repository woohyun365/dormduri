import type { LegalDocumentPageResponse } from '@repo/legal-contract';
import { ChevronRight } from 'lucide-react';
import { toLegalVersionCounts } from '../model/legalDocumentModel';
import { legalScreenCopy } from '../model/legalScreenCopy';

// The one line at the document's end, after the article on changes: the way to the page of all versions, which keeps
// every earlier text, its period and what each version changed (LB-R6, LB-R10). It is there however few they are, since
// the documents themselves name it (Owner 2026-12-26).
export function VersionListLink({
  versions,
  href,
}: {
  versions: LegalDocumentPageResponse['versions'];
  href: string;
}) {
  const counts = toLegalVersionCounts(versions);
  return (
    <a
      href={href}
      className="mt-16 flex min-h-14 items-center gap-2 border-y border-stroke-subtle text-body-sm font-bold hover:text-fg-brand focus-visible:focus-ring print:hidden"
    >
      {legalScreenCopy.versionListTitle}{' '}
      {counts ? (
        <span className="ml-auto font-normal text-fg-muted">
          {legalScreenCopy.versionCounts(counts.current, counts.previous)}
        </span>
      ) : null}
      <ChevronRight
        aria-hidden="true"
        className={`size-4 shrink-0 text-fg-muted ${counts ? '' : 'ml-auto'}`}
      />
    </a>
  );
}
