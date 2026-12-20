import type { RetentionCaseReason } from '@repo/database/enums';
import type { RetentionIdentityHmacKey, RetentionSealKey } from '@repo/retention-data-access';

export interface RetainedIdentityDecisionInput {
  deletedAt: Date;
  disputeOpen?: boolean;
  reportOpen?: boolean;
  enforcementRecord?: boolean;
  legalHoldReason?:
    | 'LAW_ENFORCEMENT_REQUEST'
    | 'INTERNAL_DISPUTE_REVIEW'
    | 'SAFETY_INCIDENT'
    | 'ADMIN_LEGAL_REVIEW'
    | null;
  manualRetentionUntil?: Date | null;
}

export interface RetainedIdentityDecision {
  retentionCaseReason: RetentionCaseReason;
  legalHoldReason: RetainedIdentityDecisionInput['legalHoldReason'];
  holdUntil: Date | null;
}

export interface RetainedIdentitySnapshotInput extends RetainedIdentityDecisionInput {
  userId: string;
  metadata?: unknown;
}

export interface RetainedIdentityOwnerOptions {
  /** null: store no identifier payload. Unset: the public key of the runtime bundle. */
  identifierSealKey?: RetentionSealKey | null;
  /** Unset: the HMAC key of the runtime bundle (a fixed local key outside production). */
  identityHmacKey?: RetentionIdentityHmacKey;
}
