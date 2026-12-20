import {
  LegalHoldReason,
  RetainedVaultObjectTarget,
  RetentionAccessReason,
  RetentionCaseReason,
} from '@repo/database/enums';
import {
  RETENTION_EXPORT_REASONS,
  retainedVaultObjectTargetSchema,
  retentionAccessReasonSchema,
  retentionCaseReasonSchema,
  retentionHoldReasonSchema,
  retentionLegalHoldReasonSchema,
} from '@repo/shared/backoffice';
import { describe, expect, it } from 'vitest';

// The RRPD request contract repeats database enum values so the backoffice Web can parse them without the database
// package. These cases keep the copies equal to the database.
const sorted = (values: readonly string[]) => [...values].sort();

describe('RRPD contract codes against the database enums', () => {
  it('opens for the database access reasons and exports for two of them', () => {
    expect(sorted(retentionAccessReasonSchema.options)).toEqual(
      sorted(Object.values(RetentionAccessReason)),
    );
    const reasons: readonly string[] = retentionAccessReasonSchema.options;
    expect(RETENTION_EXPORT_REASONS.filter((reason) => !reasons.includes(reason))).toEqual([]);
  });

  it('holds for case reasons and legal hold kinds of the database', () => {
    expect(sorted(retentionCaseReasonSchema.options)).toEqual(
      sorted(Object.values(RetentionCaseReason)),
    );
    const caseReasons: readonly string[] = Object.values(RetentionCaseReason);
    expect(
      retentionHoldReasonSchema.options.filter((reason) => !caseReasons.includes(reason)),
    ).toEqual([]);
    expect(sorted(retentionLegalHoldReasonSchema.options)).toEqual(
      sorted(Object.values(LegalHoldReason)),
    );
  });

  it('names the vault object targets of the database', () => {
    expect(sorted(retainedVaultObjectTargetSchema.options)).toEqual(
      sorted(Object.values(RetainedVaultObjectTarget)),
    );
  });
});
