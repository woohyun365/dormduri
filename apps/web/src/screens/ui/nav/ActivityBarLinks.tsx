'use client';

import { Bell, CircleHelp, CircleUserRound, Settings } from 'lucide-react';
import { use } from 'react';
import { activityCopy } from '../model/activityCopy';
import { servicePaths } from '../model/servicePaths';
import { BarIconLink } from './BarIconLink';
import { serviceRoute } from './serviceRoute';
import { UnreadCountContext } from './UnreadCount';

// The links on the right of the service bar (Owner OUX-Q9 B): notifications with the unread count, then the help
// center, then the member's own hub and the settings hub (Owner 2026-12-16: the person icon stands before the
// gear). Each goes to its page in the same tab (OUX-Q14) and is marked on that page.
export function ActivityBarLinks({
  unreadCount,
  current,
}: {
  /** Without it, the count its page's gate put in UnreadCountContext. */
  unreadCount?: number;
  current?: 'notifications' | 'support' | 'me' | 'settings';
}) {
  const pageCount = use(UnreadCountContext);
  return (
    <>
      <BarIconLink
        href={servicePaths.notifications}
        label={activityCopy.notifications}
        icon={Bell}
        count={unreadCount ?? pageCount}
        countLabel={activityCopy.unread}
        current={current === 'notifications'}
      />
      <BarIconLink
        href={servicePaths.support}
        label={activityCopy.support}
        icon={CircleHelp}
        current={current === 'support'}
      />
      <BarIconLink
        href={serviceRoute(servicePaths.me)}
        label={activityCopy.me}
        icon={CircleUserRound}
        current={current === 'me'}
      />
      <BarIconLink
        href={serviceRoute(servicePaths.settings)}
        label={activityCopy.settings}
        icon={Settings}
        current={current === 'settings'}
      />
    </>
  );
}
