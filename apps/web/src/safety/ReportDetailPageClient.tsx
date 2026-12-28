'use client';

import { useCallback } from 'react';
import { useAuthSession, useSignedInPage } from '@/auth/hooks';
import { GatedPage } from '@/components/GatedPage';
import { readRecordAs, usePageRead } from '@/hooks/usePageRead';
import { useSendAway } from '@/hooks/useSendAway';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import { seenReport } from '@/notifications/model/seenTargets';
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
  const unreadCount = useUnreadNotifications(
    page.signedIn,
    state.status === 'ready' && !unchecked ? seenReport(state.value.report) : null,
  );

  return (
    <GatedPage page={page}>
      <ReportDetailScreen
        report={readRecordAs(state, (answer) => toReportDetail(answer.report, new Date()))}
        unreadCount={unreadCount}
        onRetry={retry}
      />
    </GatedPage>
  );
}
