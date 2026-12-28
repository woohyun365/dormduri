'use client';

import { Check, Link, Printer, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { legalScreenCopy } from '../model/legalScreenCopy';

/** How long the copy button says that it copied. */
const COPIED_MS = 2_000;

const tool =
  'inline-flex min-h-target-primary items-center rounded-control px-3 text-body-sm font-medium text-fg-muted hover:text-fg-neutral focus-visible:focus-ring';

function Face({ icon: Icon, label }: { icon: LucideIcon; label: string }) {
  return (
    <span className="flex items-center gap-1.5 whitespace-nowrap">
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      {label}
    </span>
  );
}

// The document's two tools, printing (the paper copy, G-LU6) and copying this page's address. The copy button says that it
// copied in its own place, as wide as before; its name stays, and the line for screen readers tells the rest. A browser
// that refuses the clipboard says so under the buttons.
export function DocumentTools() {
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
  return (
    <div>
      <div
        role="group"
        aria-label={legalScreenCopy.actionsLabel}
        className="-ml-3 flex sm:-mr-3 sm:ml-0"
      >
        <button type="button" className={tool} onClick={() => window.print()}>
          <Face icon={Printer} label={legalScreenCopy.printLabel} />
        </button>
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
      <p role="status" className={copy && !copied ? 'mt-2 text-body-sm text-fg-muted' : 'sr-only'}>
        {copy ? (copied ? legalScreenCopy.copyLinkDone : legalScreenCopy.copyLinkUnavailable) : ''}
      </p>
    </div>
  );
}
