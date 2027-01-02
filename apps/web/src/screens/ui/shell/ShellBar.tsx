import { Headset } from 'lucide-react';
import type { Route } from 'next';
import type { ReactNode } from 'react';
import { HomeLink } from '../frame/HomeLink';
import { serviceBarWidth } from '../frame/serviceBarWidth';
import { activityCopy } from '../model/activityCopy';
import { servicePaths } from '../model/servicePaths';
import { BarIconLink } from '../nav/BarIconLink';
import { NotificationBell } from '../nav/NotificationBell';
import { BellIcon } from './ShellIcons';

// The bar over the pages of the tabs: the logo, the help center and the bell with what is unread, and in a wide window the
// tabs between them (Owner 2027-01-01). What the member's own pages opened from the bar before, the profile tab holds. It
// stands on the page's own ground without a line under it, and the page scrolls under it out of focus. The logo stands where
// the bar of the other pages has it (fe.ds.member-bar).
export function ShellBar({
  homeHref,
  unreadCount,
  tabs,
}: {
  homeHref: Route;
  unreadCount: number;
  tabs: ReactNode;
}) {
  return (
    <header data-spacing="steady" className="shell-bar px-gutter lg:px-10">
      <div
        className={`mx-auto flex h-14 w-full items-center justify-between gap-3 tabs-on-top:h-22 ${serviceBarWidth}`}
      >
        <div className="flex tabs-on-top:flex-1">
          <HomeLink href={homeHref} />
        </div>
        <div className="hidden tabs-on-top:block">{tabs}</div>
        <div className="-mr-2.5 flex items-center justify-end tabs-on-top:mr-0 tabs-on-top:flex-1">
          <BarIconLink
            href={servicePaths.support}
            label={activityCopy.support}
            icon={Headset}
            look="shell"
          />
          <NotificationBell count={unreadCount} current={false} icon={BellIcon} look="shell" />
        </div>
      </div>
    </header>
  );
}
