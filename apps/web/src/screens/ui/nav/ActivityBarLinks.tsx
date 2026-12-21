import { Bell, CircleHelp } from 'lucide-react';
import { activityCopy } from '../model/activityCopy';
import { servicePaths } from '../model/servicePaths';
import { BarIconLink } from './BarIconLink';

// The links on the right of the service bar (Owner OUX-Q9 B): notifications with the unread count, then the help
// center. Each goes to its page in the same tab (OUX-Q14) and is marked on that page.
export function ActivityBarLinks({
  unreadCount = 0,
  current,
}: {
  unreadCount?: number;
  current?: 'notifications' | 'support';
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
    </>
  );
}
