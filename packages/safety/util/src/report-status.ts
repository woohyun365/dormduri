import type { ReportMemberOutcome, ReportMemberStatus } from '@repo/safety-contract';

// The report review states (docs/policies/incident-enforcement.md). SUBMITTED means nobody has started the review yet.
export const REPORT_STATUSES = ['SUBMITTED', 'IN_REVIEW', 'RESOLVED'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

// The one list of open states. Duplicate intake, its partial unique index and the account deletion hold
// (data-retention.md DR-R7) read it, so a new state has to be placed in one of the two lists.
export const OPEN_REPORT_STATUSES = [
  'SUBMITTED',
  'IN_REVIEW',
] as const satisfies readonly ReportStatus[];
export const CLOSED_REPORT_STATUSES = ['RESOLVED'] as const satisfies readonly ReportStatus[];

export const REPORT_RESOLUTIONS = ['DISMISSED', 'NO_ACTION', 'ACTION_TAKEN'] as const;
export type ReportResolution = (typeof REPORT_RESOLUTIONS)[number];

const NEXT_STATUSES: Record<ReportStatus, readonly ReportStatus[]> = {
  SUBMITTED: ['IN_REVIEW', 'RESOLVED'],
  IN_REVIEW: ['RESOLVED'],
  RESOLVED: [],
};

/** Whether a report may go from one state to another. The write itself is conditional on the state it leaves. */
export function canMoveReport(from: ReportStatus, to: ReportStatus): boolean {
  return NEXT_STATUSES[from].includes(to);
}

const MEMBER_STATUSES: Record<ReportStatus, ReportMemberStatus> = {
  SUBMITTED: 'RECEIVED',
  IN_REVIEW: 'IN_REVIEW',
  RESOLVED: 'RESOLVED',
};

/** The stage the reporting member sees. */
export function toReportMemberStatus(status: ReportStatus): ReportMemberStatus {
  return MEMBER_STATUSES[status];
}

/** The outcome the reporting member sees. A dismissed report reads as no action, so the member cannot tell them apart. */
export function toReportMemberOutcome(resolution: ReportResolution): ReportMemberOutcome;
export function toReportMemberOutcome(
  resolution: ReportResolution | null,
): ReportMemberOutcome | null;
export function toReportMemberOutcome(
  resolution: ReportResolution | null,
): ReportMemberOutcome | null {
  if (resolution === null) return null;
  return resolution === 'ACTION_TAKEN' ? 'ACTION_TAKEN' : 'NO_ACTION';
}
