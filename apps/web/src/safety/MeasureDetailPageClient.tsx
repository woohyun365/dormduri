'use client';

import { useCallback } from 'react';
import { useAuthSession, useRestrictedBar, useSignedInPage } from '@/auth/hooks';
import { GatedPage } from '@/components/GatedPage';
import { readRecordAs, usePageRead } from '@/hooks/usePageRead';
import { useSendAway } from '@/hooks/useSendAway';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import { seenMeasure } from '@/hooks/seenTargets';
import { MeasureDetailScreen, toMeasureDetail } from '@/screens/safety';
import { measurePath } from '@/screens/ui/model/servicePaths';
import { safetyApi } from './api/safetyApi';

// One measure's controller (/account/records/measures/[id]). A measure that is gone or another member's reads as missing.
// Nothing of it shows before the session is checked (AU-R76).
export default function MeasureDetailPageClient({ id }: { id: string }) {
  const path = measurePath(id);
  const session = useAuthSession();
  const page = useSignedInPage(session, { path });
  const restricted = useRestrictedBar(session);
  const sendAway = useSendAway(path);
  const read = useCallback((signal: AbortSignal) => safetyApi.measure(id, signal), [id]);
  const { state, retry } = usePageRead(read, {
    keep: 'never',
    when: page.signedIn,
    onRefused: sendAway,
  });
  // Its notifications are read with it. The page around it has the count (RecordsPageClient).
  useUnreadNotifications(
    page.signedIn && !restricted,
    state.status === 'ready' ? seenMeasure(state.value.notice) : null,
  );

  return (
    <GatedPage page={page}>
      <MeasureDetailScreen
        measure={readRecordAs(state, (answer) => toMeasureDetail(answer.notice, new Date()))}
        restricted={restricted !== undefined}
        onRetry={retry}
      />
    </GatedPage>
  );
}
