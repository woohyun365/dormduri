'use client';

import type { SupportTicketResponse } from '@repo/shared/support';
import { useCallback } from 'react';
import type { AccountResult } from '@/auth/api';
import { usePageRead } from '@/hooks/usePageRead';
import { measureLabels } from '@/screens/safety';
import { reportTitle } from '@/screens/ui/model/reportNames';
import type { AppealedRead, AppealedRecord } from '@/screens/support';
import { measurePath, reportPath } from '@/screens/ui/model/servicePaths';
import { safetyApi } from '../api/safetyApi';

async function readRecord(
  id: string,
  isReport: boolean,
  signal: AbortSignal,
): Promise<AccountResult<AppealedRecord>> {
  if (isReport) {
    const answer = await safetyApi.report(id, signal);
    if (!answer.ok) return answer;
    const { targetType, targetLabel } = answer.data.report;
    return {
      ok: true,
      data: { title: reportTitle(targetType, targetLabel), path: reportPath(id) },
    };
  }
  const answer = await safetyApi.measure(id, signal);
  return answer.ok
    ? {
        ok: true,
        data: { title: measureLabels[answer.data.notice.actionType], path: measurePath(id) },
      }
    : answer;
}

// The report or the measure an appeal is about, read beside the inquiry; null for any other inquiry and when it cannot
// be read (the inquiry's page then says only the appeal's kind).
export function useAppealedRecord(ticket: SupportTicketResponse | null): AppealedRead {
  const id = ticket?.appealCategory ? ticket.relatedEntityId : null;
  const isReport = ticket?.appealCategory === 'REPORT_RESULT';
  const read = useCallback(
    (signal: AbortSignal) => readRecord(id ?? '', isReport, signal),
    [id, isReport],
  );
  const { state } = usePageRead(read, { keep: 'never', when: id !== null });
  if (id === null || state.status === 'unavailable') return null;
  return state.status === 'ready' ? state.value : state.status;
}
