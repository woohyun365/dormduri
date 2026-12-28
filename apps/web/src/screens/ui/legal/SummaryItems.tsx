import { useId } from 'react';
import { legalDocumentCopy } from '../model/legalDocumentCopy';

// '주요 내용': the version's own key points, before the contents. Nothing when a version has none.
export function SummaryItems({
  items,
  headingTag: Heading,
}: {
  items: readonly string[];
  /** The level under the title that stands above it. */
  headingTag: 'h2' | 'h3';
}) {
  const id = useId();
  if (items.length === 0) return null;
  return (
    <section aria-labelledby={id}>
      <Heading id={id} className="text-body-lg font-bold">
        {legalDocumentCopy.summaryLabel}
      </Heading>
      <ul className="mt-3 list-disc space-y-1.5 pl-6 text-body-lg">
        {items.map((item, index) => (
          <li key={`${index}:${item}`} className="break-keep wrap-anywhere">
            {item}
          </li>
        ))}
      </ul>
    </section>
  );
}
