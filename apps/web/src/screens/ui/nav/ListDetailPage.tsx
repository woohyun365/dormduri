'use client';

import type { Route } from 'next';
import type { ReactNode } from 'react';
import type { AuthPalette } from '../form';
import { PanesPage, type PaneOpen } from '../frame/PanesPage';
import { ActivityBarLinks } from './ActivityBarLinks';
import { ActivityMenu, type MenuPage } from './ActivityMenu';
import { LogoutProgress, restrictedFrame, type RestrictedBar } from './RestrictedPage';

// A list of the help center's menu and what it opens, the member's inquiries and their reports and measures: side by side
// from lg, and one page each below it (PanesPage). A suspended or banned member gets the restricted page's frame (AU-R164):
// one column without the menu and without the list beside what is open, and the logout in the bar. Every part keeps its place
// in the tree for both, so what is written in a pane stays when the session check changes who opened it.
export function ListDetailPage({
  current,
  unreadCount,
  restricted,
  homeHref,
  open,
  alone,
  title,
  description,
  list,
  action,
  palette,
  children,
}: {
  current: Exclude<MenuPage, 'support'>;
  unreadCount: number;
  restricted?: RestrictedBar;
  homeHref: Route;
  open: PaneOpen;
  /** The list cannot be chosen from: it is read, could not be read or is empty. */
  alone?: boolean;
  title: string;
  description?: string;
  list: ReactNode;
  action?: ReactNode;
  palette?: AuthPalette;
  children?: ReactNode;
}) {
  const frame = restricted
    ? (({ homeHref, back, barActions }) => ({ homeHref, trail: back, barActions }))(
        restrictedFrame(restricted),
      )
    : {
        homeHref,
        menu: <ActivityMenu current={current} />,
        barActions: <ActivityBarLinks unreadCount={unreadCount} current="support" />,
      };
  return (
    <PanesPage
      {...frame}
      open={open}
      alone={alone}
      single={restricted !== undefined}
      title={title}
      description={description}
      progress={
        restricted ? (
          // A talk takes a phone's whole width, and this line does not.
          <div
            className={
              open === 'talk' && restricted.logout === 'failed'
                ? 'max-md:px-gutter max-md:pt-4'
                : 'contents'
            }
          >
            <LogoutProgress logout={restricted.logout} />
          </div>
        ) : null
      }
      list={list}
      action={action}
      palette={palette}
    >
      {children}
    </PanesPage>
  );
}
