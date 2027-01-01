'use client';

import { useCallback } from 'react';
import { useAuthSession, useSignedInPage } from '@/auth/hooks';
import { GatedPage } from '@/components/GatedPage';
import { readRecordAs, usePageRead } from '@/hooks/usePageRead';
import { useSendAway } from '@/hooks/useSendAway';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import { seenReport } from '@/hooks/seenTargets';
import { ReportDetailScreen, toReportDetail } from '@/screens/safety';
import { reportPath } from '@/screens/ui/model/servicePaths';
import { safetyApi } from './api/safetyApi';

// One report's controller (/account/records/reports/[id]). A report that is gone or another member's reads as missing.
export default function ReportDetailPageClient({ id }: { id: string }) {
  const path = reportPath(id);
  const page = useSignedInPage(useAuthSession(), { path });
  const sendAway = useSendAway(path);
  const read = useCallback((signal: AbortSignal) => safetyApi.report(id, signal), [id]);
  const { state, unchecked, retry } = usePageRead(read, {
    keep: { name: `report:${id}` },
    when: page.signedIn,
    onRefused: sendAway,
  });
  // Its notifications are read with it. The page around it has the count (RecordsPageClient).
  useUnreadNotifications(
    page.signedIn,
    state.status === 'ready' && !unchecked ? seenReport(state.value.report) : null,
  );

  return (
    <GatedPage page={page}>
      <ReportDetailScreen
        report={readRecordAs(state, (answer) => toReportDetail(answer.report, new Date()))}
        onRetry={retry}
      />
    </GatedPage>
  );
}
