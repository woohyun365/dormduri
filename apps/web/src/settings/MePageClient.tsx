'use client';

import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import { mePaths, MeScreen, toMeSummary } from '@/screens/settings';
import { readAs, usePageRead } from '@/hooks/usePageRead';
import { safetyApi } from '@/safety/api/safetyApi';
import { useMember } from './hooks/useMember';
import { GatedPage } from '@/components/GatedPage';

/**
 * The member's own hub's controller (/me). The number of blocks comes from the first page of their list, which the block
 * list shows at once when it is opened from here; a read that fails only leaves the number out, and the member's own read
 * answers for a session that ended.
 */
export default function MePageClient() {
  const { page, member, retry } = useMember(mePaths.hub);
  const unreadCount = useUnreadNotifications(page.signedIn);
  const { state: blocks } = usePageRead(safetyApi.blocks, {
    keep: { name: 'blocks' },
    when: page.signedIn,
  });
  return (
    <GatedPage page={page}>
      <MeScreen
        me={readAs(member, toMeSummary)}
        blocked={
          blocks.status === 'ready'
            ? {
                count: blocks.value.items.length,
                more: blocks.value.pageInfo.nextCursor !== null,
              }
            : null
        }
        unreadCount={unreadCount}
        onRetry={retry}
      />
    </GatedPage>
  );
}
