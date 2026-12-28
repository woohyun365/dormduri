'use client';

import { ChevronDown, ChevronRight } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { formatLegalDate } from '@/screens/ui/model/legalDates';
import type { LegalVersionRow } from '../model/legalDocumentModel';
import { legalScreenCopy } from '../model/legalScreenCopy';

const option =
  'flex min-h-target-primary items-center justify-between gap-3 rounded-control px-3 text-body hover:bg-layer-basement focus-visible:focus-ring-inset';

// The effective date of the version on screen, which opens every version by its date and, last, the page of all versions
// with their periods and changes (LB-R6, Owner 2026-12-28). The published documents send the reader to '판 목록' on this
// page, so the link keeps that name. A native disclosure: it opens without script, and with it Esc, a press outside and
// leaving it with the keyboard close it. Paper keeps the date.
export function VersionPicker({
  rows,
  viewing,
  listHref,
}: {
  rows: LegalVersionRow[];
  /** The key of the version on screen. */
  viewing: string;
  /** The page of all versions. */
  listHref: string;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: Event) => {
      const details = ref.current;
      if (details?.open && !details.contains(event.target as Node)) details.open = false;
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('focusin', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('focusin', close);
    };
  }, []);

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Esc closes what the summary opened.
    <details
      ref={ref}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !event.currentTarget.open) return;
        event.currentTarget.open = false;
        event.currentTarget.querySelector('summary')?.focus();
      }}
      className="group/versions relative w-full sm:w-64"
    >
      <summary className="flex min-h-target-primary cursor-pointer list-none items-center justify-between gap-3 rounded-control bg-layer-basement px-4 text-body font-bold focus-visible:focus-ring print:p-0">
        <span>
          {legalScreenCopy.effectiveOn(formatLegalDate(viewing))}
          <span className="sr-only"> {legalScreenCopy.versionPickerLabel}</span>
        </span>
        <ChevronDown
          aria-hidden="true"
          className="size-5 shrink-0 text-fg-muted group-open/versions:rotate-180 print:hidden"
        />
      </summary>
      <div className="absolute top-full left-0 z-10 mt-2 w-full rounded-panel border border-stroke-subtle bg-layer-floating p-2 depth-card sm:w-82 print:hidden">
        <ul className="max-h-80 overflow-y-auto">
          {rows.map((row) => {
            const shown = row.versionKey === viewing;
            return (
              <li key={row.versionKey}>
                <a
                  href={row.href}
                  aria-current={shown ? 'true' : undefined}
                  className={`${option} ${shown ? 'bg-layer-basement font-bold' : ''}`}
                >
                  <span className="whitespace-nowrap">
                    {legalScreenCopy.effectiveOn(formatLegalDate(row.versionKey))}
                  </span>{' '}
                  {row.status === 'previous' ? null : (
                    <span className="text-label font-medium text-fg-brand">
                      {legalScreenCopy.versionPickerStatus[row.status]}
                    </span>
                  )}
                </a>
              </li>
            );
          })}
        </ul>
        <div className="mt-2 border-t border-stroke-subtle pt-2">
          <a href={listHref} className={`${option} font-medium`}>
            {legalScreenCopy.versionListTitle}
            <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-fg-muted" />
          </a>
        </div>
      </div>
    </details>
  );
}
