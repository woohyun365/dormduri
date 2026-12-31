import type { LegalDocumentResponse } from '@repo/legal-contract';
import { DocumentBody, SummaryItems, TocFolded } from '@/screens/ui/legal';
import { formatLegalDate } from '@/screens/ui/model/legalDates';
import { toLegalBlocks, toLegalToc } from '@/screens/ui/model/legalDocument';
import { legalDocumentCopy } from '@/screens/ui/model/legalDocumentCopy';
import { ReadingDialog } from '@/screens/ui/overlay';
import { legalDocumentWindowCopy } from '../model/frameCopy';

// The whole text of a document over signup's consent step and the reconsent screen: its title and effective date, the
// key points, the contents folded, the text, drawn by the parts the public pages draw it with. It shows the document the
// service answered, the version the consent is recorded for.
export function LegalDocumentWindow({
  document,
  onClose,
}: {
  document: LegalDocumentResponse;
  onClose: () => void;
}) {
  const blocks = toLegalBlocks(document.sections);
  return (
    <ReadingDialog
      title={document.title}
      closeLabel={legalDocumentWindowCopy.close}
      onDismiss={onClose}
    >
      <p className="mt-2 text-body text-fg-quiet">
        {legalDocumentCopy.effectiveOn(formatLegalDate(document.effectiveAt))}
      </p>
      <div className="mt-7 space-y-7">
        <SummaryItems items={document.summaryItems} headingTag="h3" />
        <TocFolded items={toLegalToc(blocks)} />
        <DocumentBody blocks={blocks} place="window" />
      </div>
    </ReadingDialog>
  );
}
