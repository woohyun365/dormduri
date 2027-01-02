import type { Route } from 'next';
import type { ReactNode } from 'react';
import { authRootProps, type AuthPalette } from '../form/authRoot';
import { DocumentBackground } from '../frame/DocumentBackground';
import { ShellBar } from './ShellBar';
import { ShellTabs, type ShellTabsProps } from './ShellTabs';

// The frame of the pages of the tabs: the bar on top, the page, and the tabs, which float over the foot of a phone or a
// tablet and stand in the bar of a wide window. On a phone only the first page of a tab has them (`inside` is any other), so
// they never lie over what such a page has at its foot; in a wide window they stay. The dock takes its room at the end of
// the page itself, and the page's ground is one token (layer-shell).
export function MemberShell({
  homeHref,
  unreadCount = 0,
  inside = false,
  bar,
  palette = 'auto',
  children,
  ...tabs
}: ShellTabsProps & {
  homeHref: Route;
  unreadCount?: number;
  /** A page opened from a tab's first page. */
  inside?: boolean;
  /** The bar of such a page (InsideBar), which stands where the logo's bar is until the tabs are in that one. */
  bar?: ReactNode;
  palette?: AuthPalette;
  children: ReactNode;
}) {
  const { className, ...root } = authRootProps(palette, 'shell');
  return (
    <div {...root} className={`${className} @container/shell flex min-h-svh flex-col`}>
      <div className={bar ? 'hidden tabs-on-top:contents' : 'contents'}>
        <ShellBar
          homeHref={homeHref}
          unreadCount={unreadCount}
          tabs={<ShellTabs place="top" {...tabs} />}
        />
      </div>
      {bar}
      <main
        className={`mx-auto flex w-full max-w-168 flex-1 flex-col px-4 pt-3 pb-4 lg:max-w-266 lg:px-10 tabs-on-top:pt-4 tabs-on-top:pb-14`}
      >
        {children}
      </main>
      {inside ? null : (
        <div data-bottom-action="tabs" className="tab-dock tabs-on-top:hidden">
          <ShellTabs place="dock" {...tabs} />
        </div>
      )}
      <DocumentBackground />
    </div>
  );
}
