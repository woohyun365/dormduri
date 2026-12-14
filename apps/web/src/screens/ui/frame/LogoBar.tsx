import type { ReactNode } from 'react';

// The bar on top of the exception screens: the logo, a plain link home named by the logo's lettering. The code of
// these screens loads with every page (their client parts, and the whole error screens), so the link is a plain
// anchor (a full load home is fine there) and the screen passes its logo: next/link would add its code to every
// page (measured 2026-11-17, #913), and so would BrandLogo's getImageProps on the error screens.
export function LogoBar({ logo }: { logo: ReactNode }) {
  return (
    <header className="border-b border-stroke-subtle bg-layer-default">
      <div className="mx-auto flex w-full max-w-page items-center px-gutter py-2">
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a plain link keeps next/link out of every page (see above). */}
        <a
          href="/"
          className="flex min-h-target-primary shrink-0 items-center rounded-control focus-visible:focus-ring"
        >
          {logo}
        </a>
      </div>
    </header>
  );
}
