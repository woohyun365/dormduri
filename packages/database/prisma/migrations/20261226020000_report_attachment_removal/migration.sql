-- A report carries no files (docs/policies/incident-enforcement.md): no upload ever existed and the member Web always sent
-- an empty list, so the two attachment columns and the event that recorded unverified pointers go. A pointer or an event
-- that a hand-made request left behind is deleted with them: it names no stored file, and the report itself, its text and
-- its other events stay. Prisma runs the statements one by one, so one explicit transaction keeps a failed run from
-- leaving half of it.
BEGIN;

-- AlterTable
ALTER TABLE "ReportCase" DROP COLUMN "evidenceAttachmentIds",
  DROP COLUMN "evidenceAttachmentPolicy";

-- AlterEnum
DELETE FROM "ReportCaseEvent" WHERE "eventType" = 'UNVERIFIED_ATTACHMENT_POINTERS_RECORDED';
CREATE TYPE "ReportCaseEventType_new" AS ENUM ('REPORT_SUBMITTED', 'REPORT_REPLAYED', 'REPORT_RECEIPT_NOTIFICATION_QUEUED', 'OPTIONAL_BLOCK_RESULT_RECORDED', 'RETENTION_REFERENCE_RECORDED', 'REVIEW_STARTED', 'RESOLVED');
ALTER TABLE "ReportCaseEvent" ALTER COLUMN "eventType" TYPE "ReportCaseEventType_new"
  USING ("eventType"::text::"ReportCaseEventType_new");
DROP TYPE "ReportCaseEventType";
ALTER TYPE "ReportCaseEventType_new" RENAME TO "ReportCaseEventType";

COMMIT;
