-- Lets a report be closed (docs/policies/incident-enforcement.md): SUBMITTED, IN_REVIEW and RESOLVED replace SUBMITTED
-- and EVIDENCE_ONLY, an EVIDENCE_ONLY report goes back to SUBMITTED because nobody reviewed it, and the report carries
-- when the review started and how it was closed. The two candidate events go with their rows: no code reads them. The
-- duplicate intake index names the old status values, so it is dropped before the type changes and made again after it.
-- Prisma runs the statements one by one, so one explicit transaction keeps a failed run from leaving half of it, and
-- keeps duplicate reports out while the index is gone.
BEGIN;

-- DropIndex
DROP INDEX "ReportCase_reporter_target_reason_open_key";

-- AlterEnum
CREATE TYPE "ReportStatus_new" AS ENUM ('SUBMITTED', 'IN_REVIEW', 'RESOLVED');
ALTER TABLE "ReportCase" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "ReportCase" ALTER COLUMN "status" TYPE "ReportStatus_new"
  USING (CASE "status"::text WHEN 'EVIDENCE_ONLY' THEN 'SUBMITTED' ELSE "status"::text END::"ReportStatus_new");
DROP TYPE "ReportStatus";
ALTER TYPE "ReportStatus_new" RENAME TO "ReportStatus";
ALTER TABLE "ReportCase" ALTER COLUMN "status" SET DEFAULT 'SUBMITTED';

-- CreateIndex
CREATE UNIQUE INDEX "ReportCase_reporter_target_reason_open_key"
  ON "ReportCase"("reporterUserId", "targetType", "targetId", "reason")
  WHERE "status" IN ('SUBMITTED', 'IN_REVIEW');

-- AlterEnum
DELETE FROM "ReportCaseEvent"
  WHERE "eventType" IN ('HIGH_RISK_ALERT_CANDIDATE_RECORDED', 'PROFILE_MISMATCH_FEEDBACK_CANDIDATE_RECORDED');
CREATE TYPE "ReportCaseEventType_new" AS ENUM ('REPORT_SUBMITTED', 'REPORT_REPLAYED', 'REPORT_RECEIPT_NOTIFICATION_QUEUED', 'OPTIONAL_BLOCK_RESULT_RECORDED', 'RETENTION_REFERENCE_RECORDED', 'UNVERIFIED_ATTACHMENT_POINTERS_RECORDED', 'REVIEW_STARTED', 'RESOLVED');
ALTER TABLE "ReportCaseEvent" ALTER COLUMN "eventType" TYPE "ReportCaseEventType_new"
  USING ("eventType"::text::"ReportCaseEventType_new");
DROP TYPE "ReportCaseEventType";
ALTER TYPE "ReportCaseEventType_new" RENAME TO "ReportCaseEventType";

-- AlterEnum
ALTER TYPE "ReportActorType" ADD VALUE 'OPERATOR';

-- CreateEnum
CREATE TYPE "ReportResolution" AS ENUM ('DISMISSED', 'NO_ACTION', 'ACTION_TAKEN');

-- AlterTable
ALTER TABLE "ReportCase" ADD COLUMN "reviewStartedAt" TIMESTAMPTZ(3),
  ADD COLUMN "resolution" "ReportResolution";

-- AlterTable
ALTER TABLE "ReportCaseEvent" ADD COLUMN "operatorAuditEventId" TEXT;

-- A closed report has its closing time and resolution and an open one has neither; a report in review has its start time
-- and one nobody reviewed has none. A report may be closed without a review start.
ALTER TABLE "ReportCase" ADD CONSTRAINT "ReportCase_review_state_check" CHECK (
  ("status" = 'RESOLVED') = ("closedAt" IS NOT NULL)
  AND ("status" = 'RESOLVED') = ("resolution" IS NOT NULL)
  AND ("status" <> 'SUBMITTED' OR "reviewStartedAt" IS NULL)
  AND ("status" <> 'IN_REVIEW' OR "reviewStartedAt" IS NOT NULL)
);

COMMIT;
