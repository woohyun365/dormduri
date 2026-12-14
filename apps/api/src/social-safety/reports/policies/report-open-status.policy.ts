import type { ReportStatus } from '@repo/database/enums';

// A report has no closing status yet, so every received report is open. Duplicate intake and the
// account deletion hold (data-retention.md DR-R7) read this one set.
export const OPEN_REPORT_STATUSES = [
  'SUBMITTED',
  'EVIDENCE_ONLY',
] as const satisfies readonly ReportStatus[];
