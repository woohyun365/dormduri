import type { ReactNode } from 'react';
import { SummaryItems } from '@/screens/ui/legal';
import {
  MAJOR_CHANGE_LABEL,
  type LegalChangeSummaryView,
  type LegalDocumentView,
} from '../model/legalDocumentModel';
import { legalScreenCopy } from '../model/legalScreenCopy';
import { DocumentTools } from './DocumentInfoBand';
import { HeadingLink } from './HeadingLink';
import { LegalTitle } from './LegalTitle';

const comparisonLink =
  'whitespace-nowrap font-medium text-fg-brand underline underline-offset-4 focus-visible:focus-ring';

const CHANGES_ID = 'legal-changes';

// What the version changed, in the look of the key points that follow it (Owner 2026-12-28). With major changes the words
// before them stay a plain line over the label, and the changes are a list under it; without them the change summary label
// (LB-R10) stands over the text. The link to the comparison ends it (Owner 2026-11-26).
function ChangeSummary({ summary, link }: { summary: LegalChangeSummaryView; link: ReactNode }) {
  const listed = summary.majorChanges.length > 0;
  const lead = summary.summary && <p className="text-body-lg">{summary.summary}</p>;
  return (
    <section
      aria-labelledby={CHANGES_ID}
      className="border-b border-stroke-subtle space-y-3 pb-6 break-keep wrap-anywhere"
    >
      {listed && lead}
      <h2 id={CHANGES_ID} className="text-body-lg font-bold">
        {listed ? MAJOR_CHANGE_LABEL : legalScreenCopy.changeSummaryLabel}
      </h2>
      {!listed && lead}
      {listed && (
        <ul aria-labelledby={CHANGES_ID} className="list-disc space-y-1.5 pl-6 text-body-lg">
          {summary.majorChanges.map((change, index) => (
            // A summary may repeat a sentence; its place in the text keeps each item apart.
            <li key={`${index}:${change}`}>{change}</li>
          ))}
        </ul>
      )}
      {link && <p className="text-body">{link}</p>}
    </section>
  );
}

// Title → effective date and tools → at a version address, what the version changed → summary (G-LU2, G-LU3, G-LU5). The
// one h1 is the document's own title; what the document is for is said to screen readers only (Owner 2026-12-28). The
// document's own address shows the version in force and nothing of what it changed (`changesShown` false): the page of
// all versions opens that (LB-R10, Owner 2026-12-26). With a comparison table on the page, the change summary links to it
// ('변경 내용 보기', D-LU18).
export function DocumentIntro({
  view,
  intro,
  versions,
  changesShown,
  comparisonTargetId,
}: {
  view: LegalDocumentView;
  intro: string;
  /** Where the reader changes the version. */
  versions: ReactNode;
  changesShown: boolean;
  comparisonTargetId?: string;
}) {
  const link = comparisonTargetId && (
    <HeadingLink targetId={comparisonTargetId} className={comparisonLink}>
      {legalScreenCopy.comparisonLinkLabel}
    </HeadingLink>
  );
  return (
    <header className="space-y-6">
      <LegalTitle size="document">{view.title}</LegalTitle>
      <p className="sr-only">{intro}</p>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        {versions}
        <div className="print:hidden">
          <DocumentTools />
        </div>
      </div>
      {changesShown && view.changeSummary ? (
        <ChangeSummary summary={view.changeSummary} link={link} />
      ) : (
        link && <p className="text-body-sm">{link}</p>
      )}
      <SummaryItems items={view.summaryItems} headingTag="h2" />
    </header>
  );
}
