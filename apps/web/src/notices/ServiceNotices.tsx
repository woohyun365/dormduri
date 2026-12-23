'use client';

import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { NoticeBand } from '@/screens/notices';
import { StandingNotice } from '@/screens/ui/frame';
import { NoticeRecord } from './shown/noticeRecord';
import { useShownNotices } from './shown/useShownNotices';

// Stands the notice band on every page of a layout (/notices, /support, /me, /settings, /notifications) under its bar.
// `member` says whether a login may be there; the record of what a member closed decides, and without a login the
// device's memory counts. These pages open no notice window: that is the arrival screen's.
export function ServiceNotices({ member, children }: { member: boolean; children: ReactNode }) {
  const { notices, shown } = useShownNotices({ member }, usePathname());
  return (
    <NoticeRecord value={notices}>
      <StandingNotice
        value={(width) => <NoticeBand notices={shown.band} inner={width} onClose={notices.close} />}
      >
        {children}
      </StandingNotice>
    </NoticeRecord>
  );
}
