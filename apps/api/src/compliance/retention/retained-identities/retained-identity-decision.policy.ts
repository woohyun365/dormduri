import type {
  RetainedIdentityDecision,
  RetainedIdentityDecisionInput,
} from './retained-identity.types.js';
import {
  RETENTION_DAY_MS,
  THREE_YEARS_DAYS,
  WITHDRAWAL_ANCHOR_DISPOSAL_MARGIN_MS,
  WITHDRAWAL_ANCHOR_HOLD_DAYS,
} from '../catalogue/retention-periods.js';

export function resolveRetainedIdentityDecision(
  input: RetainedIdentityDecisionInput,
): RetainedIdentityDecision {
  if (input.legalHoldReason) {
    return {
      retentionCaseReason: 'LEGAL_HOLD',
      legalHoldReason: input.legalHoldReason,
      holdUntil: input.manualRetentionUntil ?? null,
    };
  }

  if (input.disputeOpen) {
    return {
      retentionCaseReason: 'DISPUTE_RESPONSE',
      legalHoldReason: null,
      holdUntil: safetyRecordHoldUntil(input.deletedAt),
    };
  }

  if (input.reportOpen) {
    return {
      retentionCaseReason: 'REPORT_REVIEW',
      legalHoldReason: null,
      holdUntil: safetyRecordHoldUntil(input.deletedAt),
    };
  }

  if (input.enforcementRecord) {
    return {
      retentionCaseReason: 'ENFORCEMENT_RECORD',
      legalHoldReason: null,
      holdUntil: safetyRecordHoldUntil(input.deletedAt),
    };
  }

  return {
    retentionCaseReason: 'ACCOUNT_DELETION',
    legalHoldReason: null,
    holdUntil: withdrawalAnchorHoldUntil(input.deletedAt),
  };
}

// The end of the hold of a withdrawal without another reason to keep the anchor.
export function withdrawalAnchorHoldUntil(deletedAt: Date) {
  return new Date(
    addDays(deletedAt, WITHDRAWAL_ANCHOR_HOLD_DAYS).getTime() -
      WITHDRAWAL_ANCHOR_DISPOSAL_MARGIN_MS,
  );
}

// The end of a REPORT_REVIEW·DISPUTE_RESPONSE·ENFORCEMENT_RECORD hold, also for a report that comes after the withdrawal.
export function safetyRecordHoldUntil(deletedAt: Date) {
  return addDays(deletedAt, THREE_YEARS_DAYS);
}

// `enforcementRecord` counts records from this time on: the same 3 years an enforcement record is kept
// (data-retention.md DR-R5) and a REPORT_REVIEW·DISPUTE_RESPONSE·ENFORCEMENT_RECORD hold lasts.
export function resolveEnforcementRecordWindowStart(deletedAt: Date) {
  return addDays(deletedAt, -THREE_YEARS_DAYS);
}

function addDays(date: Date, days: number) {
  return new Date(date.getTime() + days * RETENTION_DAY_MS);
}
