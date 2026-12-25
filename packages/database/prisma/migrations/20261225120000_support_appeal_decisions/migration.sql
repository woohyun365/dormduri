-- An operator ends an appeal against a measure with a final decision (docs/policies/incident-enforcement.md IE-R9). Only
-- new enum values and nullable columns: the image before this one keeps working. The new values are not used here, so one
-- explicit transaction holds them and the columns, and a failed run leaves none of it.
BEGIN;

-- AlterEnum
ALTER TYPE "NotificationKind" ADD VALUE 'SUPPORT_APPEAL_RESOLVED';

-- AlterEnum
ALTER TYPE "AdminAuditAction" ADD VALUE 'APPEAL_DECIDE';
ALTER TYPE "AdminAuditAction" ADD VALUE 'APPEAL_RECORD';

-- CreateEnum
CREATE TYPE "SupportAppealOutcome" AS ENUM ('UPHELD', 'REVOKED', 'CHANGED');

-- AlterTable
ALTER TABLE "SupportTicket" ADD COLUMN     "appealDecidedAt" TIMESTAMPTZ(3),
ADD COLUMN     "appealAuditEventId" TEXT,
ADD COLUMN     "appealOutcome" "SupportAppealOutcome";

-- A decision names when and by whose action, and stands only on a closed appeal.
ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_appeal_decision_check" CHECK (
  ("appealOutcome" IS NULL) = ("appealDecidedAt" IS NULL)
  AND ("appealOutcome" IS NULL) = ("appealAuditEventId" IS NULL)
  AND ("appealOutcome" IS NULL OR ("category" = 'APPEAL' AND "status" = 'CLOSED'))
);

COMMIT;
