'use client';

import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { quietButton } from '../controls/buttons';
import type { AuthPalette } from '../form';
import { ServicePage, type PageBack } from '../frame/ServicePage';
import { activityCopy } from '../model/activityCopy';
import { loginThenPath } from '../model/servicePaths';
import { ActivityBarLinks } from './ActivityBarLinks';
import { ActivityMenu, type MenuPage } from './ActivityMenu';
import { RestrictedPage, type RestrictedBar } from './RestrictedPage';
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

// A page of the activity area. A member gets frame A (Owner OUX-Q10): the bar's notification and help center icons,
// the activity menu from lg and the way back below it. Someone not logged in (the notices, the help center home,
// Owner OUX-Q13) gets one column and a login link in the bar that asks to come back to this page. The login follows
// that only for a page whose root is in LOGIN_RETURN_PATH_ROOTS (screens/auth) and goes to the arrival screen
// otherwise, so the PR that opens such a page without a login adds its root there. A suspended or banned member gets
// the restricted page's frame, whose way back is the restriction (AU-R164): no menu, no list beside it and no action
// over it. The bands are functions, so the
// screen that gives one is a client component as well.
export function ActivityPage({
  current,
  viewer,
  back = true,
  title,
  description,
  headerAction,
  homeHref,
  aboveBar,
  topNotice,
  listPane,
  palette = 'auto',
  children,
}: {
  current: MenuPage;
  viewer: ActivityViewer;
  back?: PageBack;
  title: string;
  description?: ReactNode;
  headerAction?: ReactNode;
  homeHref: Route;
  aboveBar?: (width: string) => ReactNode;
  topNotice?: (width: string) => ReactNode;
  /** The list a detail page belongs to, beside it from 2xl (Owner OUX-Q16). */
  listPane?: ReactNode;
  palette?: AuthPalette;
  children: ReactNode;
}) {
  if (!viewer.signedIn) {
    return (
      <ServicePage
        layout="single"
        palette={palette}
        back={typeof back === 'object' ? back : false}
        barActions={
          <Link href={serviceRoute(loginThenPath(viewer.returnTo))} className={quietButton}>
            {activityCopy.login}
          </Link>
        }
        homeHref={homeHref}
        aboveBar={aboveBar}
        topNotice={topNotice}
        title={title}
        description={description}
        headerAction={headerAction}
        listPane={listPane}
      >
        {children}
      </ServicePage>
    );
  }
  if (viewer.restricted) {
    return (
      <RestrictedPage
        bar={viewer.restricted}
        palette={palette}
        topNotice={topNotice}
        title={title}
        description={description}
      >
        {children}
      </RestrictedPage>
    );
  }
  return (
    <ServicePage
      layout="menu"
      palette={palette}
      back={back}
      menu={<ActivityMenu current={current} unreadCount={viewer.unreadCount} />}
      barActions={
        <ActivityBarLinks
          unreadCount={viewer.unreadCount}
          current={current === 'notifications' || current === 'support' ? current : undefined}
        />
      }
      homeHref={homeHref}
      aboveBar={aboveBar}
      topNotice={topNotice}
      title={title}
      description={description}
      headerAction={headerAction}
      listPane={listPane}
    >
      {children}
    </ServicePage>
  );
}
