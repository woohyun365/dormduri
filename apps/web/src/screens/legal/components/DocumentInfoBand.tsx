'use client';

import { Check, Link, Printer, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { legalScreenCopy } from '../model/legalScreenCopy';

/** How long the copy button says that it copied. */
const COPIED_MS = 2_000;

const tool =
  'inline-flex min-h-target-primary flex-1 items-center justify-center rounded-control px-3 text-body-sm font-medium text-fg-muted hover:text-fg-neutral focus-visible:focus-ring sm:flex-none';

function Face({ icon: Icon, label }: { icon: LucideIcon; label: string }) {
  return (
    <span className="flex items-center gap-1.5 whitespace-nowrap">
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      {label}
    </span>
  );
}

// The document's dates with its two tools, printing (the paper copy, G-LU6) and copying this page's address, between two
// thin lines (Owner 2026-12-26). Below sm the tools take the row under the dates, half of it each. The copy button says
// that it copied in its own place, as wide as before; its name stays, and the line for screen readers tells the rest. A
// browser that refuses the clipboard says so under the band. Paper shows the dates alone.
export function DocumentInfoBand({
  effectiveDate,
  lastModifiedDate,
}: {
  effectiveDate: string;
  lastModifiedDate: string;
}) {
  // A new object for every press, so that pressing again keeps the answer up for its whole time.
  const [copy, setCopy] = useState<{ readonly done: boolean } | null>(null);
  useEffect(() => {
    if (!copy?.done) return undefined;
    const timer = setTimeout(() => setCopy(null), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copy]);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopy({ done: true });
    } catch {
      setCopy({ done: false });
    }
  }

  const copied = copy?.done === true;
  const dates = [
    [legalScreenCopy.effectiveLabel, effectiveDate],
    [legalScreenCopy.lastModifiedLabel, lastModifiedDate],
  ] as const;
  return (
    <div>
      <div className="border-t border-b border-t-fg-neutral border-b-stroke-subtle sm:flex sm:flex-wrap sm:items-center sm:justify-between">
        <dl className="flex sm:gap-12">
          {dates.map(([label, date]) => (
            <div key={label} className="flex-1 py-3 sm:flex-none">
              <dt className="text-label text-fg-muted">{label}</dt>
              <dd className="text-body-sm font-medium whitespace-nowrap">{date}</dd>
            </div>
          ))}
        </dl>
        <div
          role="group"
          aria-label={legalScreenCopy.actionsLabel}
          className="flex items-center border-t border-stroke-subtle sm:-mr-3 sm:border-t-0 print:hidden"
        >
          <button type="button" className={tool} onClick={() => window.print()}>
            <Face icon={Printer} label={legalScreenCopy.printLabel} />
          </button>
          <span aria-hidden="true" className="h-4 border-l border-stroke-subtle" />
          <button type="button" className={tool} onClick={copyLink}>
            <span className="grid justify-items-center">
              <span className={`col-start-1 row-start-1 ${copied ? 'opacity-0' : ''}`}>
                <Face icon={Link} label={legalScreenCopy.copyLinkLabel} />
              </span>
              <span
                aria-hidden="true"
                className={`col-start-1 row-start-1 text-fg-brand ${copied ? '' : 'invisible'}`}
              >
                <Face icon={Check} label={legalScreenCopy.copyLinkDoneShort} />
              </span>
            </span>
          </button>
        </div>
      </div>
      <p
        role="status"
        className={copy && !copied ? 'mt-2 text-body-sm text-fg-muted print:hidden' : 'sr-only'}
      >
        {copy ? (copied ? legalScreenCopy.copyLinkDone : legalScreenCopy.copyLinkUnavailable) : ''}
      </p>
    </div>
  );
}
