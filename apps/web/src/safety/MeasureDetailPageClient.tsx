'use client';

import { useCallback } from 'react';
import { useAuthSession, useSignedInPage } from '@/auth/hooks';
import { GatedPage } from '@/components/GatedPage';
import { readRecordAs, usePageRead } from '@/hooks/usePageRead';
import { useSendAway } from '@/hooks/useSendAway';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import { MeasureDetailScreen, toMeasureDetail } from '@/screens/safety';
import { measurePath } from '@/screens/ui/model/servicePaths';
import { safetyApi } from './api/safetyApi';

// One measure's controller (/account/records/measures/[id]). A measure that is gone or another member's reads as missing.
export default function MeasureDetailPageClient({ id }: { id: string }) {
  const path = measurePath(id);
  const page = useSignedInPage(useAuthSession(), { path });
  const unreadCount = useUnreadNotifications(page.signedIn);
  const sendAway = useSendAway(path);
  const read = useCallback((signal: AbortSignal) => safetyApi.measure(id, signal), [id]);
  const { state, retry } = usePageRead(read, { when: page.signedIn, onRefused: sendAway });

  return (
    <GatedPage page={page}>
      <MeasureDetailScreen
        measure={readRecordAs(state, (answer) => toMeasureDetail(answer.notice, new Date()))}
        unreadCount={unreadCount}
        onRetry={retry}
      />
    </GatedPage>
  );
}
