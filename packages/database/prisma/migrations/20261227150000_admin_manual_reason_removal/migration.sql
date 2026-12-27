-- No code writes ADMIN_MANUAL, so the value leaves the two reason types (#1583). The five columns below are all that use
-- them. PostgreSQL cannot drop one value, so each type is made again and its columns move to it; the check that names
-- values of the type goes first and comes back as it was.

-- Before any change: a row that still has the value stops the migration, and a person decides what its reason becomes.
-- It stands before the transaction because Prisma reports a failure inside one without its message.
DO $$
DECLARE
  used TEXT;
BEGIN
  SELECT string_agg(format('%s: %s', place, rows), ', ' ORDER BY place) INTO used
  FROM (
    SELECT 'AdminApprovalRequest.retentionHoldReason' AS place, count(*) AS rows
      FROM "AdminApprovalRequest" WHERE "retentionHoldReason" = 'ADMIN_MANUAL'
    UNION ALL
    SELECT 'RetainedIdentityHold.holdReason', count(*)
      FROM "RetainedIdentityHold" WHERE "holdReason" = 'ADMIN_MANUAL'
    UNION ALL
    SELECT 'RetainedVaultObjectHold.holdReason', count(*)
      FROM "RetainedVaultObjectHold" WHERE "holdReason" = 'ADMIN_MANUAL'
    UNION ALL
    SELECT 'RetentionCase.reason', count(*)
      FROM "RetentionCase" WHERE "reason" = 'ADMIN_MANUAL'
    UNION ALL
    SELECT 'UserDisplayIdentityNicknameChangeEvent.reason', count(*)
      FROM "UserDisplayIdentityNicknameChangeEvent" WHERE "reason" = 'ADMIN_MANUAL'
  ) AS counts
  WHERE rows > 0;

  IF used IS NOT NULL THEN
    RAISE EXCEPTION 'ADMIN_MANUAL is still in use, nothing was changed (%)', used;
  END IF;
END
$$;

-- Prisma runs the statements one by one, so one explicit transaction keeps a failed run from leaving half of it. A row
-- written after the check above fails the cast below, and all of it rolls back.
BEGIN;

-- AlterEnum
ALTER TABLE "AdminApprovalRequest" DROP CONSTRAINT "AdminApprovalRequest_retention_hold_check";
CREATE TYPE "RetentionCaseReason_new" AS ENUM ('ACCOUNT_DELETION', 'REPORT_REVIEW', 'ENFORCEMENT_RECORD', 'DISPUTE_RESPONSE', 'LEGAL_HOLD', 'CHAT_THREAD_ARCHIVE');
ALTER TABLE "RetentionCase" ALTER COLUMN "reason" TYPE "RetentionCaseReason_new"
  USING ("reason"::text::"RetentionCaseReason_new");
ALTER TABLE "RetainedIdentityHold" ALTER COLUMN "holdReason" TYPE "RetentionCaseReason_new"
  USING ("holdReason"::text::"RetentionCaseReason_new");
ALTER TABLE "RetainedVaultObjectHold" ALTER COLUMN "holdReason" TYPE "RetentionCaseReason_new"
  USING ("holdReason"::text::"RetentionCaseReason_new");
ALTER TABLE "AdminApprovalRequest" ALTER COLUMN "retentionHoldReason" TYPE "RetentionCaseReason_new"
  USING ("retentionHoldReason"::text::"RetentionCaseReason_new");
DROP TYPE "RetentionCaseReason";
ALTER TYPE "RetentionCaseReason_new" RENAME TO "RetentionCaseReason";
ALTER TABLE "AdminApprovalRequest"
  ADD CONSTRAINT "AdminApprovalRequest_retention_hold_check"
  CHECK (
    ("kind"::text = 'RETENTION_HOLD') = ("retentionHoldReason" IS NOT NULL)
    AND COALESCE(
      "retentionHoldReason" IN ('LEGAL_HOLD', 'DISPUTE_RESPONSE', 'REPORT_REVIEW', 'ENFORCEMENT_RECORD'),
      true
    )
    AND COALESCE("retentionHoldReason" = 'LEGAL_HOLD', false) = ("retentionLegalHoldReason" IS NOT NULL)
    AND ("retentionHoldUntil" IS NULL OR "kind"::text = 'RETENTION_HOLD')
    AND ("kind"::text <> 'RETENTION_HOLD' OR "retentionHoldUntil" IS NOT NULL OR "retentionLegalHoldReason" IS NOT NULL)
    AND ("kind"::text = 'RETENTION_HOLD_RELEASE') = ("retentionReleaseReason" IS NOT NULL)
    AND COALESCE("retentionReleaseReason" ~ '^[A-Z][A-Z0-9_]{0,63}$', true)
  );

-- AlterEnum
CREATE TYPE "DisplayIdentityNicknameChangeReason_new" AS ENUM ('USER_REQUEST', 'REPORT_REVIEW', 'ENFORCEMENT_ACTION', 'SAFETY_INCIDENT', 'RESERVED_OR_BLOCKED_TERM', 'ACCOUNT_DELETION', 'ENFORCEMENT_LIFTED');
ALTER TABLE "UserDisplayIdentityNicknameChangeEvent" ALTER COLUMN "reason" TYPE "DisplayIdentityNicknameChangeReason_new"
  USING ("reason"::text::"DisplayIdentityNicknameChangeReason_new");
DROP TYPE "DisplayIdentityNicknameChangeReason";
ALTER TYPE "DisplayIdentityNicknameChangeReason_new" RENAME TO "DisplayIdentityNicknameChangeReason";

COMMIT;
