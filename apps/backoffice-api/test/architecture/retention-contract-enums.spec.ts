import { readFileSync } from 'node:fs';
import {
  AdminApprovalRequestKind,
  AdminAuditAction,
  AdminAuditTargetType,
  AdminRole,
  LegalHoldReason,
  RetainedVaultObjectTarget,
  RetentionAccessReason,
  RetentionCaseReason,
} from '@repo/database/enums';
import {
  backofficeRoleSchema,
  RETENTION_EXPORT_REASONS,
  retainedVaultObjectTargetSchema,
  retentionAccessReasonSchema,
  retentionCaseReasonSchema,
  retentionHoldReasonSchema,
  retentionLegalHoldReasonSchema,
  retentionRequestKindSchema,
} from '@repo/shared/backoffice';
import { describe, expect, it } from 'vitest';

// The RRPD request contract repeats database enum values so the backoffice Web can parse them without the database
// package. These cases keep the copies equal to the database.
const sorted = (values: readonly string[]) => [...values].sort();
const RETAINED_CODE = /^(?:RETENTION|RETAINED)_/u;

/** The retained data keys of one label table in the Web's labels.ts, read as source: the Web is not a dependency. */
function webLabelCodes(table: string): string[] {
  const source = readFileSync(
    new URL('../../../backoffice-web/src/ui/labels.ts', import.meta.url),
    'utf8',
  );
  const body = new RegExp(
    `const ${table}: Record<string, string> = \\{\\n([\\s\\S]*?)\\n\\};`,
    'u',
  ).exec(source)?.[1];
  if (!body) {
    throw new Error(`labels.ts has no ${table} table`);
  }
  return [...body.matchAll(/^ {2}([A-Z_]+):/gmu)]
    .map((match) => match[1]!)
    .filter((code) => RETAINED_CODE.test(code));
}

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

  it('stores every retention request kind and role of the contract', () => {
    const retentionKinds = Object.values(AdminApprovalRequestKind).filter((kind) =>
      RETAINED_CODE.test(kind),
    );
    expect(sorted(retentionRequestKindSchema.options)).toEqual(sorted(retentionKinds));
    expect(sorted(backofficeRoleSchema.options)).toEqual(sorted(Object.values(AdminRole)));
  });

  it('writes the audit actions and target kinds the audit screen already names', () => {
    const actions = webLabelCodes('AUDIT_ACTION_LABELS');
    expect(actions).toHaveLength(10);
    expect(sorted(actions)).toEqual(
      sorted(Object.values(AdminAuditAction).filter((action) => RETAINED_CODE.test(action))),
    );
    const targets = webLabelCodes('AUDIT_TARGET_LABELS');
    expect(targets).toHaveLength(3);
    expect(sorted(targets)).toEqual(
      sorted(Object.values(AdminAuditTargetType).filter((target) => RETAINED_CODE.test(target))),
    );
  });
});
