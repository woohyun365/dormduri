import type { AccountRestriction } from '@repo/account-contract';
import type {
  EnforcementNotice,
  EnforcementNoticeDetail,
  EnforcementPolicyBasis,
  EnforcementScope,
  MemberAppealDecision,
  MemberAppealTicketStatus,
} from '@repo/safety-contract';
import { formatDay, formatMoment } from '../../ui/model/seoulTime';
import { toMeasureRow } from './safetyAnswers';
import type { MeasureRow } from './safetyRows';

// The restriction's page (/restricted): the suspension or the ban that keeps the member out, read from the measures on
// them, and the other measures in force beside it.

export type RestrictionKind = 'SUSPENSION' | 'PERMANENT_BAN';

/** What the session itself says of the restriction: enough for the page's title when the measure cannot be read. */
export type RestrictionSummary = {
  readonly kind: RestrictionKind;
  /** The end with its time; null for a ban and for a suspension that lasts until an operator lifts it. */
  readonly end: string | null;
};

/** Where the one appeal of the measure stands: being reviewed, the operators asked, or the review is over. */
export type RestrictionAppealState = 'reviewing' | 'asked' | 'reviewed';

export type Restriction = RestrictionSummary & {
  readonly id: string;
  readonly reason: MeasureRow['reason'];
  readonly scope: EnforcementScope;
  /** The name of the season it belongs to; none for a measure of no season. */
  readonly season: string | null;
  readonly start: string;
  readonly basis: EnforcementPolicyBasis;
  readonly appeal: {
    readonly inquiryId: string;
    readonly sentAt: string;
    readonly state: RestrictionAppealState;
    /** What the operators decided on it; only a decided appeal has it. */
    readonly decision?: MemberAppealDecision['outcome'];
  } | null;
  /** It came from the decision on an appeal, so it takes none (IE-R9). */
  readonly fromAppeal?: true;
  /** The other measures in force. */
  readonly others: readonly MeasureRow[];
};

export function toRestrictionSummary(restriction: AccountRestriction): RestrictionSummary {
  return restriction.status === 'BANNED'
    ? { kind: 'PERMANENT_BAN', end: null }
    : {
        kind: 'SUSPENSION',
        end: restriction.suspendedUntil && formatMoment(restriction.suspendedUntil),
      };
}

const isRestriction = ({ actionType }: EnforcementNotice) =>
  actionType === 'SUSPENSION' || actionType === 'PERMANENT_BAN';

// A ban outlasts every suspension, and a suspension without an end every one with an end.
function lastsUntil({ actionType, effectiveUntil }: EnforcementNotice): number {
  if (actionType === 'PERMANENT_BAN') return Number.POSITIVE_INFINITY;
  return effectiveUntil === null ? Number.MAX_VALUE : new Date(effectiveUntil).getTime();
}

/** The measure the page is about: the ban or the suspension that keeps the member out the longest, or none. */
export function leadingRestriction(
  measures: readonly EnforcementNotice[],
): EnforcementNotice | null {
  return measures
    .filter(isRestriction)
    .reduce<EnforcementNotice | null>(
      (longest, measure) =>
        longest === null || lastsUntil(measure) > lastsUntil(longest) ? measure : longest,
      null,
    );
}

const appealStates: Record<MemberAppealTicketStatus, RestrictionAppealState> = {
  OPEN: 'reviewing',
  WAITING_OPERATOR: 'reviewing',
  WAITING_USER: 'asked',
  RESOLVED: 'reviewed',
  CLOSED: 'reviewed',
};

export function toRestriction(
  notice: EnforcementNoticeDetail,
  others: readonly EnforcementNotice[],
  now: Date,
): Restriction {
  const { appeal } = notice;
  return {
    id: notice.id,
    kind: notice.actionType === 'PERMANENT_BAN' ? 'PERMANENT_BAN' : 'SUSPENSION',
    reason: notice.reasonCategory,
    scope: notice.scope,
    season: notice.seasonLabel,
    start: formatMoment(notice.effectiveFrom),
    end: notice.effectiveUntil && formatMoment(notice.effectiveUntil),
    basis: notice.policyBasis,
    appeal: appeal && {
      inquiryId: appeal.id,
      sentAt: formatDay(appeal.submittedAt, now),
      state: appealStates[appeal.status],
      ...(appeal.appealDecision ? { decision: appeal.appealDecision.outcome } : {}),
    },
    ...(notice.fromAppealDecision ? { fromAppeal: true as const } : {}),
    others: others.filter(({ id }) => id !== notice.id).map((other) => toMeasureRow(other, now)),
  };
}
