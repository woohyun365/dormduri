import { BrandLogo } from '../brand';

// The bar on top of the exception screens: the logo, a plain link home named by the logo's lettering. The not-found screen ships its client
// parts with every page and the error screens load with every route, so the link is a plain anchor (a full load
// home is fine there) and the logo draws its mark from getImageProps: next/link or the next/image component
// would add their code to every page (measured 2026-11-17, #913).
export function LogoBar() {
  return (
    <header className="border-b border-stroke-subtle bg-layer-default">
      <div className="mx-auto flex w-full max-w-page items-center px-gutter py-2">
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a plain link keeps next/link out of every page (see above). */}
        <a
          href="/"
          className="flex min-h-target-primary shrink-0 items-center rounded-control focus-visible:focus-ring"
        >
          <BrandLogo />
        </a>
      </div>
    </header>
  );
}
