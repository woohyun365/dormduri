-- An operator edits the word list in the backoffice and judges the members whose nickname it finds
-- (docs/policies/community-safety.md, operator-access.md OA-R7): the review items, the audit names of the four actions and
-- the kind of target of a word list change. The new enum values cannot be taken back.

-- CreateEnum
CREATE TYPE "NicknameReviewStatus" AS ENUM ('OPEN', 'DISMISSED', 'ENFORCED', 'CLEARED');

-- AlterEnum
ALTER TYPE "AdminAuditAction" ADD VALUE 'MODERATION_TERM_CREATE';
ALTER TYPE "AdminAuditAction" ADD VALUE 'MODERATION_TERM_UPDATE';
ALTER TYPE "AdminAuditAction" ADD VALUE 'NICKNAME_RECHECK';
ALTER TYPE "AdminAuditAction" ADD VALUE 'NICKNAME_REVIEW_DISMISS';

-- AlterEnum
ALTER TYPE "AdminAuditTargetType" ADD VALUE 'MODERATION_TERM';

-- The last nickname check is read from its audit row, among three years of audit rows.
-- CreateIndex
CREATE INDEX "AdminAuditEvent_action_occurredAt_idx" ON "AdminAuditEvent"("action", "occurredAt");

-- CreateTable
CREATE TABLE "NicknameReviewItem" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "NicknameReviewStatus" NOT NULL DEFAULT 'OPEN',
    "detectedAt" TIMESTAMPTZ(3) NOT NULL,
    "closedAt" TIMESTAMPTZ(3),
    "operatorAuditEventId" TEXT,
    "dismissedIdentityUpdatedAt" TIMESTAMPTZ(3),
    "dismissedTermIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NicknameReviewItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "NicknameReviewItem_userId_status_closedAt_idx" ON "NicknameReviewItem"("userId", "status", "closedAt");

-- CreateIndex
CREATE INDEX "NicknameReviewItem_status_detectedAt_id_idx" ON "NicknameReviewItem"("status", "detectedAt", "id");

-- AddForeignKey
ALTER TABLE "NicknameReviewItem" ADD CONSTRAINT "NicknameReviewItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "UserAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A member waits for one judgment at a time.
CREATE UNIQUE INDEX "NicknameReviewItem_userId_open_key" ON "NicknameReviewItem"("userId")
  WHERE "status" = 'OPEN';

-- An operator closes an item as DISMISSED or ENFORCED and a later check closes it as CLEARED. Only a dismissal keeps what
-- the operator judged, which the next check compares with what it finds.
ALTER TABLE "NicknameReviewItem" ADD CONSTRAINT "NicknameReviewItem_status_check" CHECK (
  ("status" = 'OPEN') = ("closedAt" IS NULL)
  AND ("status" IN ('DISMISSED', 'ENFORCED')) = ("operatorAuditEventId" IS NOT NULL)
  AND ("status" = 'DISMISSED') = ("dismissedIdentityUpdatedAt" IS NOT NULL)
  AND ("status" = 'DISMISSED' OR cardinality(COALESCE("dismissedTermIds", '{}')) = 0)
);
