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
      holdUntil: addDays(input.deletedAt, THREE_YEARS_DAYS),
    };
  }

  if (input.reportOpen) {
    return {
      retentionCaseReason: 'REPORT_REVIEW',
      legalHoldReason: null,
      holdUntil: addDays(input.deletedAt, THREE_YEARS_DAYS),
    };
  }

  if (input.enforcementRecord) {
    return {
      retentionCaseReason: 'ENFORCEMENT_RECORD',
      legalHoldReason: null,
      holdUntil: addDays(input.deletedAt, THREE_YEARS_DAYS),
    };
  }

  return {
    retentionCaseReason: 'ACCOUNT_DELETION',
    legalHoldReason: null,
    holdUntil: new Date(
      addDays(input.deletedAt, WITHDRAWAL_ANCHOR_HOLD_DAYS).getTime() -
        WITHDRAWAL_ANCHOR_DISPOSAL_MARGIN_MS,
    ),
  };
}

// `enforcementRecord` counts records from this time on: the same 3 years an enforcement record is kept
// (data-retention.md DR-R5) and a REPORT_REVIEW·DISPUTE_RESPONSE·ENFORCEMENT_RECORD hold lasts.
export function resolveEnforcementRecordWindowStart(deletedAt: Date) {
  return addDays(deletedAt, -THREE_YEARS_DAYS);
}

function addDays(date: Date, days: number) {
  return new Date(date.getTime() + days * RETENTION_DAY_MS);
}
