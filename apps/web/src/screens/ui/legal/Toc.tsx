'use client';

import { ChevronDown } from 'lucide-react';
import type { LegalTocItem } from '../model/legalDocument';
import { legalDocumentCopy } from '../model/legalDocumentCopy';
import { jumpToHeading } from './jumpToHeading';

// The table of contents: links to the document's articles in source order (G-LU3), before the text. A page shows it
// open, in two columns from md (Owner 2026-12-28); a window folds it, so the text starts on its first screen. Paper has
// neither.

const link =
  'inline-flex min-h-target-min items-center rounded-control py-1.5 text-body text-fg-muted underline-offset-4 break-keep hover:text-fg-neutral hover:underline focus-visible:focus-ring';

export function TocOpen({ items }: { items: LegalTocItem[] }) {
  if (items.length === 0) return null;
  return (
    <nav
      aria-label={legalDocumentCopy.tocLabel}
      className="border-t border-b border-t-fg-neutral border-b-stroke-subtle py-5 print:hidden"
    >
      <ol className="gap-x-10 md:columns-2">
        {items.map(({ id, text }) => (
          <li key={id} className="break-inside-avoid">
            <a href={`#${id}`} onClick={(event) => jumpToHeading(event, id)} className={link}>
              {text}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function TocFolded({ items }: { items: LegalTocItem[] }) {
  if (items.length === 0) return null;
  return (
    <details className="group/toc border-y border-stroke-subtle">
      <summary className="flex min-h-target-primary cursor-pointer list-none items-center justify-between text-body font-bold focus-visible:focus-ring">
        {legalDocumentCopy.tocLabel}
        <ChevronDown
          aria-hidden="true"
          className="size-5 shrink-0 text-fg-muted group-open/toc:rotate-180"
        />
      </summary>
      <nav aria-label={legalDocumentCopy.tocLabel} className="pb-4">
        <ol>
          {items.map(({ id, text }) => (
            <li key={id}>
              <a
                href={`#${id}`}
                onClick={(event) => {
                  // Folded again first, so that the text does not move after the jump.
                  event.currentTarget.closest('details')?.removeAttribute('open');
                  jumpToHeading(event, id, { keepAddress: true });
                }}
                className={link}
              >
                {text}
              </a>
            </li>
          ))}
        </ol>
      </nav>
    </details>
  );
}
