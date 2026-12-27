import type { Route } from 'next';
import type { MouseEventHandler, ReactNode } from 'react';
import { HomeLink } from './HomeLink';

/** The bar's one width, whatever the page under it is wide. The bands over and under the bar take it too. */
export const serviceBarWidth = 'max-w-reading lg:max-w-246';

// The bar on top of the service's pages: the logo home on the left and, when the page gives them, the bar's links on
// the right (entry B of the arrival screen: notifications and the help center, as on the right of a service's header).
// Its width is not the page's to choose, so the logo and the links stand still from page to page (fe.ds.member-bar).
export function ServiceBar({
  homeHref,
  onHomeClick,
  actions,
}: {
  /** Where the logo goes; each frame names it (#1294). */
  homeHref: Route;
  onHomeClick?: MouseEventHandler<HTMLAnchorElement>;
  actions?: ReactNode;
}) {
  return (
    <header
      data-spacing="steady"
      className="border-b border-stroke-subtle bg-layer-default px-gutter lg:px-10"
    >
      <div
        className={`mx-auto flex h-14 w-full items-center justify-between gap-3 ${serviceBarWidth}`}
      >
        <HomeLink href={homeHref} onClick={onHomeClick} />
        {actions ? <div className="-mr-2 flex items-center gap-1">{actions}</div> : null}
      </div>
    </header>
  );
}
