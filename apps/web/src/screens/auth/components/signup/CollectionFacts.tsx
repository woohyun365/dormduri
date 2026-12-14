import type { LegalDocumentSection } from '@repo/legal-contract';

// What the collection item holds folded: the consent document's own sections in the item's small size, so the member
// reads here what they agree to, and a new version of the document shows here as it is (Owner 2026-12-12: "문서에서
// 바로"). A table turns into rows, its first cell the name, for the item's width on a phone; the document window
// keeps the table with its column names.
export function CollectionFacts({ sections }: { sections: readonly LegalDocumentSection[] }) {
  return (
    <div className="my-1 flex flex-col gap-1 border-t border-stroke-subtle pt-2 text-label text-fg-muted">
      {sections.map((section, at) => (
        <FactSection key={`${section.type}-${at}`} section={section} />
      ))}
    </div>
  );
}

function FactSection({ section }: { section: LegalDocumentSection }) {
  switch (section.type) {
    case 'heading':
      return <h2 className="mt-2 font-medium text-fg-neutral first:mt-0">{section.text}</h2>;
    case 'list': {
      const List = section.ordered ? 'ol' : 'ul';
      return (
        <List
          className={`flex flex-col gap-1 pl-4 ${section.ordered ? 'list-decimal' : 'list-disc'}`}
        >
          {section.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </List>
      );
    }
    case 'table':
      return (
        <ul className="flex flex-col gap-1">
          {section.rows.map(([name, ...cells]) => (
            <li key={`${name}-${cells.join('|')}`} className="flex gap-3">
              <span className="w-16 shrink-0 font-medium">{name}</span>
              <span className="flex min-w-0 flex-col gap-1">
                {cells.map((cell, at) => (
                  <span key={`${at}-${cell}`}>{cell}</span>
                ))}
              </span>
            </li>
          ))}
        </ul>
      );
    case 'paragraph':
    case 'callout':
      return <p>{section.text}</p>;
  }
}
