'use client';

import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { quietButton } from '../controls/buttons';
import type { AuthPalette } from '../form';
import { ServicePage, type DescriptionShown, type PageBack } from '../frame/ServicePage';
import { activityCopy } from '../model/activityCopy';
import { loginThenPath, type ServicePage as ServicePageName } from '../model/servicePaths';
import { ActivityBarLinks } from './ActivityBarLinks';
import { ActivityMenu, isMenuPage, type MenuPage } from './ActivityMenu';
import { LogoutProgress, restrictedFrame, type RestrictedBar } from './RestrictedPage';
import { serviceRoute } from './serviceRoute';

/**
 * Who opens the page: a member with their unread count (and the restricted bar while the account is suspended or banned),
 * or someone not logged in coming back here after a login.
 */
export type ActivityViewer =
  | {
      readonly signedIn: true;
      readonly unreadCount: number;
      readonly restricted?: RestrictedBar;
    }
  | { readonly signedIn: false; readonly returnTo: string };

/** The activity area's pages: the help center's, which its menu opens, and those that stand alone. */
type ActivityPageName = MenuPage | Extract<ServicePageName, 'notifications' | 'notices' | 'blocks'>;

/** The icon of the bar that each page is under, if one is. */
const barIcons: Partial<Record<ActivityPageName, 'notifications' | 'support' | 'me'>> = {
  notifications: 'notifications',
  support: 'support',
  inquiries: 'support',
  records: 'support',
  blocks: 'me',
};

// A page of the activity area. A member gets the bar's icons and the way back. The three pages of the help center's menu
// have the menu instead of a way back (Owner 2026-12-28); a page under one of them (it names the pages above it) and the
// other pages stand alone in one column. Someone not logged in (the notices, the help center home, Owner OUX-Q13) gets one
// column and a login link in the bar that asks to come back to this page. The login follows that only for a page whose
// root is in LOGIN_RETURN_PATH_ROOTS (screens/auth) and goes to the arrival screen otherwise, so the PR that opens such a
// page without a login adds its root there. Its parts have no boxes, so it stands on white (Owner 2026-12-28). A suspended or banned member gets the restricted page's frame, whose way back
// is the restriction (AU-R164): no menu, no list beside it and no action over it. The bands are functions, so the screen
// that gives one is a client component as well.
export function ActivityPage({
  current,
  viewer,
  back = true,
  title,
  titleSize,
  reading,
  description,
  descriptionShown,
  headerAction,
  wide = false,
  homeHref,
  aboveBar,
  topNotice,
  listPane,
  palette = 'auto',
  children,
}: {
  current: ActivityPageName;
  viewer: ActivityViewer;
  back?: PageBack;
  title: string;
  /** `record` for a title someone wrote (ServicePage). */
  titleSize?: 'page' | 'record';
  /** The title is still being read (ServicePage). */
  reading?: boolean;
  description?: ReactNode;
  descriptionShown?: DescriptionShown;
  headerAction?: ReactNode;
  /** The page's parts take the menu pages' whole width, whoever opens it (ServicePage). */
  wide?: boolean;
  homeHref: Route;
  aboveBar?: (width: string) => ReactNode;
  topNotice?: (width: string) => ReactNode;
  /** The list a detail page belongs to, beside it from 2xl (Owner OUX-Q16). */
  listPane?: ReactNode;
  palette?: AuthPalette;
  children: ReactNode;
}) {
  const restricted = viewer.signedIn ? viewer.restricted : undefined;
  const menu = isMenuPage(current) && typeof back !== 'object' ? current : undefined;
  const everyones = { homeHref, aboveBar, headerAction, listPane };
  // One element for every viewer, so what is written on the page stays when the session check changes who opened it.
  const frame = !viewer.signedIn
    ? ({
        ...everyones,
        layout: wide ? 'menu' : 'reading',
        back: typeof back === 'object' ? back : false,
        barActions: (
          <Link href={serviceRoute(loginThenPath(viewer.returnTo))} className={quietButton}>
            {activityCopy.login}
          </Link>
        ),
      } as const)
    : restricted
      ? ({ ...restrictedFrame(restricted), layout: wide ? 'menu' : 'reading' } as const)
      : ({
          ...everyones,
          layout: menu ? 'menu' : 'reading',
          menu: menu ? <ActivityMenu current={menu} /> : undefined,
          back: menu ? false : back,
          barActions: (
            <ActivityBarLinks unreadCount={viewer.unreadCount} current={barIcons[current]} />
          ),
        } as const);
  return (
    <ServicePage
      {...frame}
      palette={palette}
      ground="plain"
      topNotice={topNotice}
      title={title}
      titleSize={titleSize}
      reading={reading}
      description={description}
      descriptionShown={descriptionShown}
      wide={wide}
    >
      {restricted ? <LogoutProgress logout={restricted.logout} /> : null}
      {children}
    </ServicePage>
  );
}
