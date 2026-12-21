import { Bell, CircleHelp, CircleUserRound, Settings } from 'lucide-react';
import { activityCopy } from '../model/activityCopy';
import { servicePaths } from '../model/servicePaths';
import { BarIconLink } from './BarIconLink';
import { serviceRoute } from './serviceRoute';

// The links on the right of the service bar (Owner OUX-Q9 B): notifications with the unread count, then the help
// center, then the member's own hub and the settings hub (Owner PC7-Q13, SET-Q10: the person icon stands before the
// gear). Each goes to its page in the same tab (OUX-Q14) and is marked on that page.
export function ActivityBarLinks({
  unreadCount = 0,
  current,
}: {
  unreadCount?: number;
  current?: 'notifications' | 'support' | 'me' | 'settings';
}) {
  return (
    <>
      <BarIconLink
        href={servicePaths.notifications}
        label={activityCopy.notifications}
        icon={Bell}
        count={unreadCount}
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
