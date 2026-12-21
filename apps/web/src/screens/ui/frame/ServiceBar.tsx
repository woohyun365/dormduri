import type { Route } from 'next';
import type { MouseEventHandler, ReactNode } from 'react';
import { HomeLink } from './HomeLink';

// The bar on top of the signed-in service's pages: the logo home on the left and, when the page gives them, the
// bar's links on the right (entry B of the arrival screen: notifications and the help center, as on the right
// of a service's header). `width` is the column's width classes, the same as the page column under it. Home is the
// landing unless the page names another: the landing sends a signed-in member on to the arrival screen.
export function ServiceBar({
  width = 'max-w-110',
  homeHref,
  onHomeClick,
  actions,
}: {
  width?: string;
  /** Where the logo goes; each frame names it (#1294). */
  homeHref: Route;
  onHomeClick?: MouseEventHandler<HTMLAnchorElement>;
  actions?: ReactNode;
}) {
  return (
    <header className="border-b border-stroke-subtle bg-layer-default px-gutter lg:px-10">
      <div className={`mx-auto flex h-14 w-full items-center justify-between gap-3 ${width}`}>
        <HomeLink href={homeHref} onClick={onHomeClick} />
        {actions ? <div className="-mr-2 flex items-center gap-1">{actions}</div> : null}
      </div>
    </header>
  );
}
