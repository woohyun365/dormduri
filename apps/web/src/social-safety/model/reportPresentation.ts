import type { ReportReason } from '@repo/safety-contract';
import { reportReasonLabels } from '@/screens/ui/model/reportNames';

export function getReportReasonOptions(): readonly { value: ReportReason; label: string }[] {
  return (Object.keys(reportReasonLabels) as ReportReason[]).map((value) => ({
    value,
    label: reportReasonLabels[value],
  }));
}

export function getReportReasonLabel(reason: ReportReason): string {
  return reportReasonLabels[reason];
}
