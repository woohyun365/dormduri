-- Links a withdrawn account to the account its owner signs up with again, so that measures, blocks and season withdrawals
-- still count (docs/policies/incident-enforcement.md IE-R10), and counts what members answer when they withdraw
-- (docs/policies/data-retention.md DR-R27, DR-R28). New tables and one nullable column: no existing row changes and an
-- API of the release before keeps working. One explicit transaction keeps a failed run from leaving half of it.
BEGIN;

-- AlterTable
ALTER TABLE "UserBlock" ADD COLUMN "carriedFromBlockId" TEXT;

-- CreateTable
CREATE TABLE "AccountCarryover" (
    "id" TEXT NOT NULL,
    "emailHash" TEXT NOT NULL,
    "hmacKeyVersion" TEXT NOT NULL,
    "withdrawnUserId" TEXT NOT NULL,
    "currentUserId" TEXT,
    "keepUntil" TIMESTAMPTZ(3) NOT NULL,
    "linkedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccountCarryover_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberFeedbackPeriod" (
    "id" TEXT NOT NULL,
    "survey" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,

    CONSTRAINT "MemberFeedbackPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MemberFeedbackCount" (
    "periodId" TEXT NOT NULL,
    "choice" TEXT NOT NULL,
    "count" INTEGER NOT NULL,

    CONSTRAINT "MemberFeedbackCount_pkey" PRIMARY KEY ("periodId","choice")
);

-- CreateIndex
CREATE UNIQUE INDEX "AccountCarryover_withdrawnUserId_key" ON "AccountCarryover"("withdrawnUserId");

-- CreateIndex
CREATE INDEX "AccountCarryover_emailHash_keepUntil_idx" ON "AccountCarryover"("emailHash", "keepUntil");

-- CreateIndex
CREATE INDEX "AccountCarryover_currentUserId_idx" ON "AccountCarryover"("currentUserId");

-- CreateIndex
CREATE INDEX "AccountCarryover_keepUntil_id_idx" ON "AccountCarryover"("keepUntil", "id");

-- CreateIndex
CREATE INDEX "MemberFeedbackPeriod_endsOn_id_idx" ON "MemberFeedbackPeriod"("endsOn", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MemberFeedbackPeriod_survey_question_startsOn_key" ON "MemberFeedbackPeriod"("survey", "question", "startsOn");

-- CreateIndex
CREATE UNIQUE INDEX "UserBlock_carriedFromBlockId_blockedUserId_key" ON "UserBlock"("carriedFromBlockId", "blockedUserId");

-- AddForeignKey
ALTER TABLE "UserBlock" ADD CONSTRAINT "UserBlock_carriedFromBlockId_fkey" FOREIGN KEY ("carriedFromBlockId") REFERENCES "UserBlock"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MemberFeedbackCount" ADD CONSTRAINT "MemberFeedbackCount_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "MemberFeedbackPeriod"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- One block a member made per pair is in force at a time. A carried block is not one the member made, so it does not
-- count here; it has its own unique key above.
DROP INDEX "UserBlock_blockerUserId_blockedUserId_active_key";
CREATE UNIQUE INDEX "UserBlock_blockerUserId_blockedUserId_active_key"
  ON "UserBlock"("blockerUserId", "blockedUserId")
  WHERE "unblockedAt" IS NULL AND "carriedFromBlockId" IS NULL;

-- A carried block is deleted, never lifted, and copies no note.
ALTER TABLE "UserBlock" ADD CONSTRAINT "UserBlock_carried_check" CHECK (
  "carriedFromBlockId" IS NULL OR ("unblockedAt" IS NULL AND "note" IS NULL)
);

-- The account that signed up again and the time it was linked are written together.
ALTER TABLE "AccountCarryover" ADD CONSTRAINT "AccountCarryover_linked_check" CHECK (
  ("currentUserId" IS NULL) = ("linkedAt" IS NULL)
);

ALTER TABLE "MemberFeedbackPeriod" ADD CONSTRAINT "MemberFeedbackPeriod_period_check" CHECK ("startsOn" <= "endsOn");
ALTER TABLE "MemberFeedbackCount" ADD CONSTRAINT "MemberFeedbackCount_count_check" CHECK ("count" > 0);

COMMIT;
