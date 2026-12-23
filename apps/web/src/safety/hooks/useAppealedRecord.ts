'use client';

import type { SupportTicketResponse } from '@repo/shared/support';
import { useEffect, useState } from 'react';
import { measureLabels, reportTitle } from '@/screens/safety';
import type { AppealedRecord } from '@/screens/support';
import { measurePath, reportPath } from '@/screens/ui/model/servicePaths';
import { safetyApi } from '../api/safetyApi';

async function readRecord(
  id: string,
  isReport: boolean,
  signal: AbortSignal,
): Promise<AppealedRecord | null> {
  if (isReport) {
    const answer = await safetyApi.report(id, signal);
    if (!answer.ok) return null;
    const { targetType, targetLabel } = answer.data.report;
    return { title: reportTitle(targetType, targetLabel), path: reportPath(id) };
  }
  const answer = await safetyApi.measure(id, signal);
  return answer.ok
    ? { title: measureLabels[answer.data.notice.actionType], path: measurePath(id) }
    : null;
}

// The report or the measure an appeal is about, read beside the inquiry; null for any other inquiry, while it is read
// and when it cannot be (the inquiry's page then says only the appeal's kind).
export function useAppealedRecord(ticket: SupportTicketResponse | null): AppealedRecord | null {
  const [record, setRecord] = useState<AppealedRecord | null>(null);
  const id = ticket?.appealCategory ? ticket.relatedEntityId : null;
  const isReport = ticket?.appealCategory === 'REPORT_RESULT';
  useEffect(() => {
    if (id === null) return;
    const controller = new AbortController();
    readRecord(id, isReport, controller.signal).then(
      (read) => {
        if (!controller.signal.aborted) setRecord(read);
      },
      () => undefined,
    );
    return () => controller.abort();
  }, [id, isReport]);
  return record;
}
