import type {
  EnforcementActionType,
  EnforcementPolicyBasis,
  EnforcementReasonCategory,
  EnforcementScope,
  MemberAppealDecision,
  MemberAppealTicketStatus,
  ReportMemberOutcome,
  ReportMemberStatus,
  ReportReason,
  ReportTargetType,
} from '@repo/safety-contract';
import type { LoadState } from '../../ui/model/loadState';

// Reports, measures and blocks as the safety pages draw them; the controllers map the API answers into these
// (./safetyAnswers.ts, ./seasonRecords.ts).

/** An operator revoked the measure, put another in its place, or showed the hidden text again. */
export type MeasureClosure = 'REVOKED' | 'REPLACED' | 'RESTORED';

/** A report the member made. */
export type ReportRow = {
  readonly id: string;
  readonly targetType: ReportTargetType;
  /** None when no nickname was kept, or when the member has left. */
  readonly targetNickname: string | null;
  readonly targetWithdrawn: boolean;
  readonly reason: ReportReason;
  readonly receivedAt: string;
  readonly stage: ReportMemberStatus;
};

/** A measure on the member, in force or ended. */
export type MeasureRow = {
  readonly id: string;
  readonly action: EnforcementActionType;
  readonly reason: EnforcementReasonCategory;
  readonly start: string;
  readonly end: string | null;
  readonly active: boolean;
  /** How an operator took it back; none for a measure in force or one that ran its course. */
  readonly closure?: MeasureClosure | null;
};

export type BlockRow = {
  readonly id: string;
  /** None when the member can no longer be seen (left, hidden). */
  readonly displayName: string | null;
  /** The day the block began, with its year (formatBlockDate). */
  readonly blockedAt: string;
  /** What the member wrote when blocking (the contract's note), shown as the reason. */
  readonly note: string | null;
};

const seoulDate = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: 'long',
  day: 'numeric',
});

/**
 * The day a block began (the contract's `blockedAt`) in Korean time, always with its year ('2026년 12월 13일'): a
 * block stays until it is lifted, so the list mixes years (Owner OUX-Q20).
 */
export function formatBlockDate(iso: string): string {
  return seoulDate.format(new Date(iso));
}

/** The block list, twenty at a time (the list contract's cursor). */
export type BlockPage = {
  readonly rows: readonly BlockRow[];
  readonly hasMore: boolean;
};

/** A report or a measure that has ended, as a season's list draws it (newest first). */
export type EndedRecord =
  | { readonly kind: 'report'; readonly row: ReportRow }
  | { readonly kind: 'measure'; readonly row: MeasureRow };

/** Reading the next page of a list: not asked, running, or failed (the button asks again). */
export type MoreRead = 'idle' | 'pending' | 'failed';

/** A season's ended records, twenty at a time. */
export type RecordPage = {
  readonly rows: readonly EndedRecord[];
  readonly hasMore: boolean;
  readonly more: MoreRead;
};

/**
 * The ended records of one season, folded into one line with how many it holds. Its list is read when the line is
 * opened; none until then.
 */
export type SeasonRecords = {
  readonly key: string;
  /** The season's name; none for the records of no season (a report about an inquiry). */
  readonly label: string | null;
  readonly reportCount: number;
  readonly measureCount: number;
  readonly records: LoadState<RecordPage> | null;
};

/**
 * The record page (Owner OUX-Q26): what is still going on (the measures in force, the reports not resolved yet), then
 * the ended records folded by season, newest season first, so a long history stays a few lines.
 */
export type SafetyRecords = {
  readonly activeMeasures: readonly MeasureRow[];
  readonly openReports: readonly ReportRow[];
  readonly seasons: readonly SeasonRecords[];
};

/** The inquiry an appeal was written as, shown on the page of what it appeals. */
export type AppealLink = {
  readonly inquiryId: string;
  readonly status: MemberAppealTicketStatus;
  /** The day it was sent. */
  readonly sentAt: string;
  /** What the operators decided on it; only a decided appeal against a measure has it. */
  readonly decision?: MemberAppealDecision['outcome'];
};

/** One report the member made (Owner OUX-Q25). */
export type ReportDetail = ReportRow & {
  /** What the member wrote with it; none when they wrote nothing. */
  readonly detail: string | null;
  /** The block asked with the report: not asked, done, or not done. */
  readonly block: 'none' | 'done' | 'failed';
  /** The day each stage began; none for a stage not reached, or passed over by a report resolved without a review. */
  readonly stages: Readonly<Record<ReportMemberStatus, string | null>>;
  /**
   * The coarse result a resolved report tells its reporter (docs/policies/incident-enforcement.md): a measure was taken,
   * or none. Which measure the reported member got and for how long is never told.
   */
  readonly result: ReportMemberOutcome | null;
  readonly appeal: AppealLink | null;
};

/** One measure on the member (Owner OUX-Q27). */
export type MeasureDetail = MeasureRow & {
  readonly scope: EnforcementScope;
  /** The name of the season it belongs to; none for a measure of no season. */
  readonly season: string | null;
  readonly basis: EnforcementPolicyBasis;
  readonly appeal: AppealLink | null;
  /** It came from the decision on an appeal, so it takes none (IE-R9). */
  readonly fromAppeal?: true;
};

/** A page of one record, or none to show: not the member's own or gone (the same answer for both). */
export type RecordRead<T> = LoadState<T> | { readonly status: 'missing' };
