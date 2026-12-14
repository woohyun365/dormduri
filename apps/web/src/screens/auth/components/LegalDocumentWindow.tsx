import type { LegalDocumentResponse, LegalDocumentSection } from '@repo/legal-contract';
import { Callout } from '@/screens/ui/form';
import { formatLegalDate } from '@/screens/ui/model/legalDates';
import { legalDocumentWindowCopy } from '../model/frameCopy';
import { AuthReadingDialog } from './AuthDialog';

// The whole text of a document over a consent (the signup's consent step, the reconsent screen): its title and effective
// date, the key points, the sections. It draws the document the service answered, the version the consent is recorded
// for.
export function LegalDocumentWindow({
  document,
  onClose,
}: {
  document: LegalDocumentResponse;
  onClose: () => void;
}) {
  const copy = legalDocumentWindowCopy;
  return (
    <AuthReadingDialog
      wide
      eyebrow={copy.eyebrow}
      title={document.title}
      meta={copy.effective(formatLegalDate(document.effectiveAt))}
      closeLabel={copy.close}
      onDismiss={onClose}
    >
      {document.summaryItems.length > 0 ? (
        <section className="flex flex-col gap-2 rounded-control bg-layer-basement p-4">
          <h3 className="text-body-sm font-medium">{copy.summary}</h3>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-body-sm text-fg-muted">
            {document.summaryItems.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {document.sections.map((section, at) => (
        <DocumentSection key={`${section.type}-${at}`} section={section} />
      ))}
    </AuthReadingDialog>
  );
}

function DocumentSection({ section }: { section: LegalDocumentSection }) {
  switch (section.type) {
    case 'heading':
      return <h3 className="text-body font-medium">{section.text}</h3>;
    case 'paragraph':
      return <p className="text-body-sm text-fg-muted">{section.text}</p>;
    case 'list': {
      const List = section.ordered ? 'ol' : 'ul';
      return (
        <List
          className={`flex flex-col gap-1 pl-5 text-body-sm text-fg-muted ${section.ordered ? 'list-decimal' : 'list-disc'}`}
        >
          {section.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </List>
      );
    }
    case 'table':
      return (
        <div className="rounded-control border border-stroke-subtle">
          <table className="w-full text-left text-body-sm">
            {section.caption ? <caption className="sr-only">{section.caption}</caption> : null}
            <thead className="bg-layer-basement">
              <tr>
                {section.headers.map((header) => (
                  <th key={header} scope="col" className="px-3 py-2 font-medium">
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {section.rows.map((row) => (
                <tr key={row.join('|')} className="border-t border-stroke-subtle">
                  {row.map((cell, at) => (
                    <td key={`${at}-${cell}`} className="px-3 py-2 align-top text-fg-muted">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'callout':
      return (
        <Callout tone={section.tone === 'WARNING' ? 'caution' : 'info'} title={section.text} />
      );
  }
}
