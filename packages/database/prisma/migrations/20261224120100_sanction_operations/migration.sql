-- What a measure without a report, a lifted or changed measure and a withdrawal by an operator leave behind
-- (docs/policies/incident-enforcement.md, docs/policies/data-retention.md). Only new nullable columns and one column that
-- may now be null: the image before this one keeps working. One explicit transaction keeps a failed run from leaving half
-- of it.
BEGIN;

-- CreateEnum
CREATE TYPE "AccountDeletionSkipReason" AS ENUM ('ACTIVE_MATCH', 'SEASON_STAGE', 'RESTRICTION_ENDED');

-- AlterTable
ALTER TABLE "Sanction" ADD COLUMN     "basis" TEXT,
ADD COLUMN     "replacedBySanctionId" TEXT,
ADD COLUMN     "revokeAuditEventId" TEXT;

-- AlterTable
ALTER TABLE "ContentMeasure" ADD COLUMN     "restoreAuditEventId" TEXT,
ADD COLUMN     "restoreReason" TEXT;

-- AlterTable
ALTER TABLE "SafetyRetentionRequest" ADD COLUMN     "operatorAuditEventId" TEXT,
ADD COLUMN     "seasonEndDate" DATE,
ADD COLUMN     "skipReason" "AccountDeletionSkipReason",
ADD COLUMN     "skippedAt" TIMESTAMPTZ(3),
ALTER COLUMN "reportCaseId" DROP NOT NULL;

-- The basis stands in for a report, and only a revoked sanction names who revoked it and what took its place.
ALTER TABLE "Sanction" ADD CONSTRAINT "Sanction_basis_check" CHECK (
  "basis" IS NULL OR "reportCaseId" IS NULL
);
ALTER TABLE "Sanction" ADD CONSTRAINT "Sanction_revoke_record_check" CHECK (
  "revokedAt" IS NOT NULL OR ("revokeAuditEventId" IS NULL AND "replacedBySanctionId" IS NULL)
);

ALTER TABLE "ContentMeasure" ADD CONSTRAINT "ContentMeasure_restore_check" CHECK (
  ("restoreReason" IS NULL) = ("restoreAuditEventId" IS NULL)
  AND ("restoreReason" IS NULL OR "status" = 'RESTORED')
);

-- A hold follows a report. A withdrawal follows an operator's request, and only it can be skipped, always with why and the
-- season it is about.
ALTER TABLE "SafetyRetentionRequest" ADD CONSTRAINT "SafetyRetentionRequest_source_check" CHECK (
  ("kind" <> 'HOLD_PLACE' OR "reportCaseId" IS NOT NULL)
  AND ("kind" <> 'ACCOUNT_DELETION' OR "reportCaseId" IS NULL)
  AND ("kind" = 'ACCOUNT_DELETION') = ("operatorAuditEventId" IS NOT NULL)
);
ALTER TABLE "SafetyRetentionRequest" ADD CONSTRAINT "SafetyRetentionRequest_skip_check" CHECK (
  ("kind" = 'ACCOUNT_DELETION' OR "skippedAt" IS NULL)
  AND ("skippedAt" IS NULL) = ("skipReason" IS NULL)
  AND ("skippedAt" IS NULL) = ("seasonEndDate" IS NULL)
);

-- A member has one withdrawal waiting at a time; a skipped one does not count.
CREATE UNIQUE INDEX "SafetyRetentionRequest_waiting_account_deletion_key" ON "SafetyRetentionRequest"("targetUserId")
  WHERE "kind" = 'ACCOUNT_DELETION' AND "skippedAt" IS NULL;

COMMIT;
