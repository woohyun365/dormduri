'use client';

import { useEffect } from 'react';
import { NoticeBand, NoticeWindow } from '@/screens/notices';
import { useShownNotices } from './shown/useShownNotices';

// The arrival screen's band and window. The screen shows before its session check answers, so the member's record waits
// for `signedIn`, as the page's own reads do.
export function useArrivalNotices(signedIn: boolean) {
  const { notices, shown } = useShownNotices(
    { member: true, opensWindow: true, recordAllowed: false },
    'arrival',
  );

  useEffect(() => {
    if (signedIn) notices.allowRecord();
  }, [notices, signedIn]);

  return {
    topNotice: (width: string) => (
      <NoticeBand notices={shown.band} inner={width} onClose={notices.close} />
    ),
    overlay:
      shown.window.length > 0 ? (
        <NoticeWindow
          notices={shown.window}
          onClose={notices.setAsideToday}
          onOpen={notices.openedFromWindow}
          onHide={notices.close}
          onDismiss={notices.dismissWindow}
        />
      ) : null,
    stopRecord: notices.stopRecord,
    allowRecord: notices.allowRecord,
  };
}
