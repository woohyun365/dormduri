import type { ReportStatus } from '@repo/database/enums';
import {
  CLOSED_REPORT_STATUSES as SAFETY_CLOSED_REPORT_STATUSES,
  OPEN_REPORT_STATUSES as SAFETY_OPEN_REPORT_STATUSES,
} from '@repo/safety-util';

// The lists live in @repo/safety-util; here they are checked against the database enum. Duplicate intake, the report
// list filter and the account deletion hold (data-retention.md DR-R7) read them from this file.
export const OPEN_REPORT_STATUSES = SAFETY_OPEN_REPORT_STATUSES satisfies readonly ReportStatus[];
export const CLOSED_REPORT_STATUSES =
  SAFETY_CLOSED_REPORT_STATUSES satisfies readonly ReportStatus[];
