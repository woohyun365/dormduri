-- Keeps what a member wrote with a feedback answer, with nothing but its period (docs/policies/data-retention.md DR-R31),
-- and names the audit event of deleting one. A new table and a new enum value: no existing value changes and the APIs of
-- the release before keep working. One explicit transaction keeps a failed run from leaving half of it.
BEGIN;

-- AlterEnum
ALTER TYPE "AdminAuditAction" ADD VALUE 'MEMBER_FEEDBACK_NOTE_DELETE';

-- CreateTable
CREATE TABLE "MemberFeedbackNote" (
    "id" TEXT NOT NULL,
    "periodId" TEXT NOT NULL,
    "body" VARCHAR(200) NOT NULL,

    CONSTRAINT "MemberFeedbackNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MemberFeedbackNote_periodId_idx" ON "MemberFeedbackNote"("periodId");

-- AddForeignKey
ALTER TABLE "MemberFeedbackNote" ADD CONSTRAINT "MemberFeedbackNote_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "MemberFeedbackPeriod"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
