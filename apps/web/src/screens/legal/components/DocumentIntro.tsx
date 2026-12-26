import type { ReactNode } from 'react';
import {
  MAJOR_CHANGE_LABEL,
  type LegalChangeSummaryView,
  type LegalDocumentView,
} from '../model/legalDocumentModel';
import { legalScreenCopy } from '../model/legalScreenCopy';
import { DocumentInfoBand } from './DocumentInfoBand';
import { HeadingLink } from './HeadingLink';
import { LegalTitle } from './LegalTitle';
import { Notice } from './Notice';

const comparisonLink =
  'whitespace-nowrap font-medium text-fg-brand underline underline-offset-4 focus-visible:focus-ring';

const MAJOR_CHANGES_ID = 'legal-major-changes';

// One title per block: with major changes the words before them stay a plain line and the major
// changes are a list under their own label; without them the change summary label (LB-R10) takes its
// own line above the text. Every sentence starts at the left; the link to the comparison table ends the
// block (Owner 2026-11-26).
function ChangeSummary({ summary, link }: { summary: LegalChangeSummaryView; link: ReactNode }) {
  return (
    <Notice>
      <div className="space-y-2">
        {summary.majorChanges.length > 0 ? (
          <>
            {summary.summary && <p>{summary.summary}</p>}
            <div>
              <p id={MAJOR_CHANGES_ID} className="font-bold">
                {MAJOR_CHANGE_LABEL}
              </p>
              <ul aria-labelledby={MAJOR_CHANGES_ID} className="mt-1 list-disc space-y-1 pl-6">
                {summary.majorChanges.map((change, index) => (
                  // A summary may repeat a sentence; its place in the text keeps each item apart.
                  <li key={`${index}:${change}`}>{change}</li>
                ))}
              </ul>
            </div>
          </>
        ) : (
          <div>
            <p className="font-bold">{legalScreenCopy.changeSummaryLabel}</p>
            <p className="mt-1">{summary.summary}</p>
          </div>
        )}
        {link && <p>{link}</p>}
      </div>
    </Notice>
  );
}

// Title → introduction → dates and tools → at a version address, what the version changed → summary (G-LU2, G-LU3,
// G-LU5). The one h1 is the document's own title. The document's own address shows the version in force and nothing of
// what it changed (`changesShown` false): the page of all versions opens that (LB-R10, Owner 2026-12-26). With a
// comparison table on the page, the change summary links to it ('변경 내용 보기', D-LU18).
export function DocumentIntro({
  view,
  intro,
  changesShown,
  comparisonTargetId,
}: {
  view: LegalDocumentView;
  intro: string;
  changesShown: boolean;
  comparisonTargetId?: string;
}) {
  const link = comparisonTargetId && (
    <HeadingLink targetId={comparisonTargetId} className={comparisonLink}>
      {legalScreenCopy.comparisonLinkLabel}
    </HeadingLink>
  );
  return (
    <header className="space-y-5">
      <LegalTitle size="document">{view.title}</LegalTitle>
      <p className="text-body text-fg-muted break-keep">{intro}</p>
      <DocumentInfoBand
        effectiveDate={view.effectiveDate}
        lastModifiedDate={view.lastModifiedDate}
      />
      {changesShown && view.changeSummary ? (
        <ChangeSummary summary={view.changeSummary} link={link} />
      ) : (
        link && <p className="text-body-sm">{link}</p>
      )}
      {view.summaryItems.length > 0 && (
        <section aria-labelledby="legal-summary-heading">
          <h2 id="legal-summary-heading" className="text-body font-bold">
            {legalScreenCopy.summaryLabel}
          </h2>
          <ul className="mt-2 list-disc space-y-1 pl-6 text-body">
            {view.summaryItems.map((item, index) => (
              <li key={`${index}:${item}`} className="break-keep wrap-anywhere">
                {item}
              </li>
            ))}
          </ul>
        </section>
      )}
    </header>
  );
}
