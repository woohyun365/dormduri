'use client';

import type { ReactNode } from 'react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import type { AuthPalette } from '@/screens/ui/form';
import { ServicePage, type DescriptionShown } from '@/screens/ui/frame';
import { ActivityBarLinks, crumbs } from '@/screens/ui/nav';
import { AccountMenu, type AccountMenuPage } from './AccountMenu';

// One frame for every page of the settings (Owner 2026-12-28): the service's bar, the settings' menu left of the page from
// lg and the way up to the hub's list below it. The menu and the title stand at the same place on each of them.
export function AccountFrame({
  current,
  title,
  description,
  descriptionShown,
  unreadCount,
  palette,
  children,
}: {
  /** The page's place in the menu. */
  current: AccountMenuPage;
  title: ReactNode;
  description?: ReactNode;
  descriptionShown?: DescriptionShown;
  /** The unread notifications the bar's bell shows. */
  unreadCount?: number;
  palette?: AuthPalette;
  children: ReactNode;
}) {
  return (
    <ServicePage
      layout="side"
      menu={<AccountMenu current={current} />}
      homeHref={AUTH_ARRIVAL_PATH}
      back={[crumbs.settings]}
      barActions={<ActivityBarLinks unreadCount={unreadCount} current="settings" />}
      title={title}
      description={description}
      descriptionShown={descriptionShown}
      palette={palette}
    >
      {children}
    </ServicePage>
  );
}

/** The column of a form in the frame, as wide as a form reads well. */
export const accountForm = 'flex w-full max-w-110 flex-col gap-5';
