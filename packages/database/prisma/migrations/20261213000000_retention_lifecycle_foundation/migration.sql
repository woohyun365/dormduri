-- Retention lifecycle foundation (docs/policies/data-retention.md, 파기 실행과 기록). Disposal picks rows by a deadline
-- column and an index, deletes the row instead of clearing its values, and writes what it deleted to
-- "DataDisposalRecord" in the same statement. Columns that later disposal tasks read are added here too.
-- No member has signed up yet, so the backfill steps touch no production row; they keep a local or restored copy whole.

-- AlterEnum
ALTER TYPE "RetainedVaultObjectTarget" ADD VALUE 'CHAT_MESSAGE_SEGMENT';

-- AlterEnum
ALTER TYPE "RetainedVaultSubjectRole" ADD VALUE 'THREAD';

-- CreateTable
CREATE TABLE "DataDisposalRecord" (
    "task" TEXT NOT NULL,
    "disposalDate" DATE NOT NULL,
    "deletedCount" INTEGER NOT NULL DEFAULT 0,
    "batchCount" INTEGER NOT NULL DEFAULT 0,
    "oldestBasisAt" TIMESTAMPTZ(3),
    "lastRunAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DataDisposalRecord_pkey" PRIMARY KEY ("task","disposalDate")
);

ALTER TABLE "DataDisposalRecord"
  ADD CONSTRAINT "DataDisposalRecord_counts_check" CHECK ("deletedCount" >= 0 AND "batchCount" >= 0);

-- CreateIndex
CREATE INDEX "DataDisposalRecord_disposalDate_idx" ON "DataDisposalRecord"("disposalDate");

-- AlterTable
ALTER TABLE "Season" ADD COLUMN     "matchHistoryMaterializedAt" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "RetainedIdentity" ADD COLUMN     "disposeAfter" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "ReportCase" ADD COLUMN     "closedAt" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "ConversationThread" ADD COLUMN     "archivedAt" TIMESTAMPTZ(3),
ADD COLUMN     "bodiesRetainedAt" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "RetainedVaultObject" ADD COLUMN     "disposeAfter" TIMESTAMPTZ(3);

-- Backfill: the per-row disposal access logs become per-task, per-KST-date disposal records.
INSERT INTO "DataDisposalRecord" ("task", "disposalDate", "deletedCount", "batchCount", "lastRunAt", "createdAt", "updatedAt")
SELECT
  CASE log."targetType" WHEN 'IDENTITY_ANCHOR' THEN 'retained-identity-anchor' ELSE 'retained-vault-object' END,
  (log."createdAt" AT TIME ZONE 'Asia/Seoul')::date,
  count(*)::integer,
  count(*)::integer,
  max(log."createdAt"),
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "RetentionAccessLog" log
WHERE log."result" = 'DISPOSED'
GROUP BY 1, 2;

DELETE FROM "RetentionAccessLog" WHERE "result" = 'DISPOSED';

-- DropForeignKey: an access log keeps naming its target after the target is deleted.
ALTER TABLE "RetentionAccessLog" DROP CONSTRAINT "RetentionAccessLog_retainedIdentityId_fkey";

-- DropForeignKey
ALTER TABLE "RetentionAccessLog" DROP CONSTRAINT "RetentionAccessLog_retainedVaultObjectId_fkey";

-- Backfill: rows already disposed by clearing their values are deleted; their disposal is recorded above.
DELETE FROM "RetainedVaultObject" WHERE "state" = 'DISPOSED';

DELETE FROM "RetainedIdentity" WHERE "retentionDisposedAt" IS NOT NULL;

-- Backfill: disposeAfter from the unreleased holds. Null while one has no end, the latest end otherwise, now when none.
UPDATE "RetainedIdentity" AS identity
SET "disposeAfter" = CASE WHEN holds."openEnded" THEN NULL ELSE COALESCE(holds."latestHoldUntil", CURRENT_TIMESTAMP) END
FROM (
  SELECT
    anchor."id",
    COALESCE(bool_or(hold."id" IS NOT NULL AND hold."holdUntil" IS NULL), false) AS "openEnded",
    max(hold."holdUntil") AS "latestHoldUntil"
  FROM "RetainedIdentity" anchor
  LEFT JOIN "RetainedIdentityHold" hold
    ON hold."retainedIdentityId" = anchor."id" AND hold."releasedAt" IS NULL
  GROUP BY anchor."id"
) AS holds
WHERE holds."id" = identity."id";

UPDATE "RetainedVaultObject" AS vault
SET "disposeAfter" = CASE WHEN holds."openEnded" THEN NULL ELSE COALESCE(holds."latestHoldUntil", CURRENT_TIMESTAMP) END
FROM (
  SELECT
    object."id",
    COALESCE(bool_or(hold."id" IS NOT NULL AND hold."holdUntil" IS NULL), false) AS "openEnded",
    max(hold."holdUntil") AS "latestHoldUntil"
  FROM "RetainedVaultObject" object
  LEFT JOIN "RetainedVaultObjectHold" hold
    ON hold."retainedVaultObjectId" = object."id" AND hold."releasedAt" IS NULL
  GROUP BY object."id"
) AS holds
WHERE holds."id" = vault."id";

-- Backfill: an archived thread's archivedAt is the time of its last archive transition.
UPDATE "ConversationThread" AS thread
SET "archivedAt" = COALESCE(
  (SELECT max(event."occurredAt") FROM "ConversationThreadLifecycleEvent" event
    WHERE event."threadId" = thread."id" AND event."eventType" = 'THREAD_ARCHIVED'),
  (SELECT max(event."occurredAt") FROM "ConversationThreadLifecycleEvent" event
    WHERE event."threadId" = thread."id"),
  thread."updatedAt"
)
WHERE thread."status" = 'ARCHIVED';

-- Backfill: a member who withdrew before this migration loses the profile basics and dismissed notices the account
-- deletion now deletes at withdrawal.
DELETE FROM "UserProfileBasics" AS basics
USING "UserAccount" AS account
WHERE basics."userId" = account."id" AND account."deletedAt" IS NOT NULL;

DELETE FROM "UserDismissedNotice" AS notice
USING "UserAccount" AS account
WHERE notice."userId" = account."id" AND account."deletedAt" IS NOT NULL;

-- AlterEnum
BEGIN;
CREATE TYPE "RetainedVaultObjectState_new" AS ENUM ('RETAINED', 'FAILED_MANUAL_REVIEW');
ALTER TABLE "RetainedVaultObject" ALTER COLUMN "state" DROP DEFAULT;
ALTER TABLE "RetainedVaultObject" ALTER COLUMN "state" TYPE "RetainedVaultObjectState_new" USING ("state"::text::"RetainedVaultObjectState_new");
ALTER TYPE "RetainedVaultObjectState" RENAME TO "RetainedVaultObjectState_old";
ALTER TYPE "RetainedVaultObjectState_new" RENAME TO "RetainedVaultObjectState";
DROP TYPE "RetainedVaultObjectState_old";
ALTER TABLE "RetainedVaultObject" ALTER COLUMN "state" SET DEFAULT 'RETAINED';
COMMIT;

-- AlterEnum
BEGIN;
CREATE TYPE "RetentionAccessResult_new" AS ENUM ('DISCLOSED', 'DENIED');
ALTER TABLE "RetentionAccessLog" ALTER COLUMN "result" TYPE "RetentionAccessResult_new" USING ("result"::text::"RetentionAccessResult_new");
ALTER TYPE "RetentionAccessResult" RENAME TO "RetentionAccessResult_old";
ALTER TYPE "RetentionAccessResult_new" RENAME TO "RetentionAccessResult";
DROP TYPE "RetentionAccessResult_old";
COMMIT;

-- DropIndex
DROP INDEX "RetainedIdentity_retentionDisposedAt_deletedAt_idx";

-- DropIndex: one retained chat segment holds many messages.
DROP INDEX "ConversationMessage_retainedVaultObjectId_key";

-- DropIndex
DROP INDEX "RetentionAccessLog_logRetentionHoldUntil_logRetentionDispos_idx";

-- AlterTable
ALTER TABLE "RetainedIdentity" DROP COLUMN "retentionDisposalReason",
DROP COLUMN "retentionDisposedAt";

-- AlterTable
ALTER TABLE "RetainedVaultObject" DROP COLUMN "disposalReason",
DROP COLUMN "disposedAt";

-- AlterTable
ALTER TABLE "RetentionAccessLog" DROP COLUMN "logRetentionDisposalReason",
DROP COLUMN "logRetentionDisposedAt";

-- DropTable: the 2-year review is gone and access log disposal is a disposal task.
DROP TABLE "RetentionReviewJob";

-- DropEnum
DROP TYPE "RetentionReviewJobTarget";

-- CreateIndex
CREATE INDEX "UserAccount_deletedAt_id_idx" ON "UserAccount"("deletedAt", "id");

-- CreateIndex
CREATE INDEX "RetainedIdentity_disposeAfter_id_idx" ON "RetainedIdentity"("disposeAfter", "id");

-- CreateIndex
CREATE INDEX "UserBookmark_seasonId_id_idx" ON "UserBookmark"("seasonId", "id");

-- CreateIndex
CREATE INDEX "UserBlock_unblockedAt_id_idx" ON "UserBlock"("unblockedAt", "id");

-- CreateIndex
CREATE INDEX "ReportCase_createdAt_id_idx" ON "ReportCase"("createdAt", "id");

-- CreateIndex
CREATE INDEX "SupportTicket_closedAt_id_idx" ON "SupportTicket"("closedAt", "id");

-- CreateIndex
CREATE INDEX "MatchRequest_createdAt_id_idx" ON "MatchRequest"("createdAt", "id");

-- CreateIndex: referencing columns of the season participant cascade.
CREATE INDEX "MatchRequest_requesterParticipantId_idx" ON "MatchRequest"("requesterParticipantId");

-- CreateIndex
CREATE INDEX "MatchRequest_receiverParticipantId_idx" ON "MatchRequest"("receiverParticipantId");

-- CreateIndex
CREATE INDEX "ActiveMatch_createdAt_id_idx" ON "ActiveMatch"("createdAt", "id");

-- CreateIndex
CREATE INDEX "SeasonMatchHistoryEntry_createdAt_id_idx" ON "SeasonMatchHistoryEntry"("createdAt", "id");

-- CreateIndex
CREATE INDEX "SeasonMatchHistoryEntry_counterpartParticipantId_idx" ON "SeasonMatchHistoryEntry"("counterpartParticipantId");

-- CreateIndex
CREATE INDEX "ConversationThread_openedByParticipantId_idx" ON "ConversationThread"("openedByParticipantId");

-- CreateIndex
CREATE INDEX "ConversationThread_archivedAt_id_idx" ON "ConversationThread"("archivedAt", "id");

-- CreateIndex
CREATE INDEX "UserNotification_createdAt_id_idx" ON "UserNotification"("createdAt", "id");

-- CreateIndex
CREATE INDEX "NotificationCampaign_createdAt_id_idx" ON "NotificationCampaign"("createdAt", "id");

-- CreateIndex
CREATE INDEX "OperatorAlert_createdAt_id_idx" ON "OperatorAlert"("createdAt", "id");

-- CreateIndex
CREATE INDEX "RetainedVaultObject_disposeAfter_id_idx" ON "RetainedVaultObject"("disposeAfter", "id");

-- CreateIndex
CREATE INDEX "RetentionAccessLog_logRetentionHoldUntil_id_idx" ON "RetentionAccessLog"("logRetentionHoldUntil", "id");

-- CreateIndex
CREATE INDEX "AuthMailOutboxEvent_completedAt_id_idx" ON "AuthMailOutboxEvent"("completedAt", "id");
