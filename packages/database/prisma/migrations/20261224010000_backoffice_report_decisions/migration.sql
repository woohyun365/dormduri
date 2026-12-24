-- An operator reviews and decides reports in the backoffice (docs/policies/incident-enforcement.md): the audit names of the
-- two actions, the account changes and notifications a decision leaves, and what it asks the retention_worker role to do.
-- Only additions: the image before this one keeps working. The new enum values cannot be taken back.

-- AlterEnum
ALTER TYPE "AccountChangeEventType" ADD VALUE 'ACCOUNT_SUSPENDED';
ALTER TYPE "AccountChangeEventType" ADD VALUE 'ACCOUNT_BANNED';
ALTER TYPE "AccountChangeEventType" ADD VALUE 'SUSPENSION_ENDED';

-- AlterEnum
ALTER TYPE "AdminAuditAction" ADD VALUE 'REPORT_REVIEW_START';
ALTER TYPE "AdminAuditAction" ADD VALUE 'REPORT_DECIDE';

-- AlterEnum
ALTER TYPE "NotificationKind" ADD VALUE 'REPORT_RESOLVED';
ALTER TYPE "NotificationKind" ADD VALUE 'ENFORCEMENT_APPLIED';
ALTER TYPE "NotificationKind" ADD VALUE 'PROFILE_FEEDBACK';

-- AlterEnum
ALTER TYPE "NotificationTargetType" ADD VALUE 'ENFORCEMENT';

-- AlterEnum
ALTER TYPE "SafetyRetentionRequestKind" ADD VALUE 'HOLD_RELEASE';
ALTER TYPE "SafetyRetentionRequestKind" ADD VALUE 'BLOCK_SETTLE';

-- The jobs that end suspensions and delete hidden texts, and the disposal three years after a record was made.
-- CreateIndex
CREATE INDEX "Sanction_endsAt_id_idx" ON "Sanction"("endsAt", "id");

-- CreateIndex
CREATE INDEX "Sanction_createdAt_id_idx" ON "Sanction"("createdAt", "id");

-- CreateIndex
CREATE INDEX "ContentMeasure_status_deletionDueAt_id_idx" ON "ContentMeasure"("status", "deletionDueAt", "id");

-- CreateIndex
CREATE INDEX "ContentMeasure_createdAt_id_idx" ON "ContentMeasure"("createdAt", "id");
