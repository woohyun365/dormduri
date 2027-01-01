import Link from 'next/link';
import { BrandLogo } from '@/screens/ui/brand';
import { legalDocumentPaths, type PublicLegalDocumentKind } from '@/screens/ui/model/legalAddress';
import { legalDocumentNames, legalScreenCopy } from '../../model/legalScreenCopy';

const documentOrder = [
  'TERMS_OF_SERVICE',
  'PRIVACY_POLICY',
] as const satisfies PublicLegalDocumentKind[];

// Shell B (legal only): logo home and the switch between the two documents; the way back stands before the
// title (LegalTitle). No sign-up call on a document page. The privacy policy link is bolder than the terms link (G-LU11), so
// weight cannot tell the current document: it has the dark words and a thin line under them, the other one muted words
// (Owner 2026-12-26). It sticks from lg;
// below lg it scrolls away so the document gets the small screen. The page order is the order seen at
// every width, so the keyboard follows it (WCAG 2.4.3): from sm one row; below sm the logo has its own
// row and the documents follow it.
// The page of a document's versions marks that document as the place it belongs to, not as the page itself.
export function LegalShellHeader({
  current,
  marks = 'page',
}: {
  current: PublicLegalDocumentKind;
  marks?: 'page' | 'true';
}) {
  return (
    <header className="border-b border-stroke-subtle bg-layer-default lg:sticky lg:top-0 lg:z-20 print:hidden">
      <div className="mx-auto flex w-full max-w-page flex-wrap items-center justify-between gap-x-4 px-gutter py-2">
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- the landing opens as a document of its own (screens/landing/README.md). */}
        <a
          href="/"
          aria-label={legalScreenCopy.homeLabel}
          className="flex min-h-target-primary shrink-0 items-center rounded-control focus-visible:focus-ring"
        >
          <BrandLogo />
        </a>
        <span aria-hidden="true" className="basis-full sm:hidden" />
        <nav
          aria-label={legalScreenCopy.documentNavLabel}
          className="flex flex-wrap gap-x-1 break-keep sm:flex-1 sm:justify-end"
        >
          {documentOrder.map((kind) => {
            const isCurrent = kind === current;
            return (
              // The two documents switch like tabs: the history entry is replaced, so '이전 화면으로'
              // and the browser's back button return to the page the reader came from (Owner 2026-11-17).
              <Link
                key={kind}
                href={legalDocumentPaths[kind]}
                replace
                aria-current={isCurrent ? marks : undefined}
                className={`inline-flex min-h-target-primary items-center rounded-control px-3 text-body-sm hover:text-fg-neutral focus-visible:focus-ring ${
                  kind === 'PRIVACY_POLICY' ? 'font-bold' : 'font-medium'
                } ${isCurrent ? 'text-fg-neutral' : 'text-fg-muted'}`}
              >
                <span
                  className={`border-b py-1 ${isCurrent ? 'border-fg-neutral' : 'border-transparent'}`}
                >
                  {legalDocumentNames[kind]}
                </span>
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
