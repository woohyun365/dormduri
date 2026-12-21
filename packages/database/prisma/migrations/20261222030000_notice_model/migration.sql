-- Notices with a state, a publication window, maintenance times and the operators who wrote them, and the notices a member
-- closed (docs/policies/notification-inbox.md, data-retention.md DR-R21). The season column goes: no code writes it. An
-- existing row stays visible only when it meets the new checks; the others become drafts, and a value that breaks a
-- check is emptied. Prisma runs the statements one by one, so one explicit transaction keeps a failed run from leaving
-- half of it. The new audit values are not used here: a value added in a transaction cannot be used in it.
BEGIN;

-- AlterEnum
ALTER TYPE "AdminAuditAction" ADD VALUE 'NOTICE_DRAFT_CREATE';
ALTER TYPE "AdminAuditAction" ADD VALUE 'NOTICE_DRAFT_UPDATE';
ALTER TYPE "AdminAuditAction" ADD VALUE 'NOTICE_DRAFT_DISCARD';
ALTER TYPE "AdminAuditAction" ADD VALUE 'NOTICE_PUBLISH';
ALTER TYPE "AdminAuditAction" ADD VALUE 'NOTICE_SCHEDULE_CANCEL';
ALTER TYPE "AdminAuditAction" ADD VALUE 'NOTICE_PUBLISHED_UPDATE';
ALTER TYPE "AdminAuditAction" ADD VALUE 'NOTICE_WITHDRAW';

-- AlterEnum
ALTER TYPE "AdminAuditTargetType" ADD VALUE 'GLOBAL_NOTICE';

-- CreateEnum
CREATE TYPE "NoticeStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'WITHDRAWN');

-- CreateEnum: from the least to the most urgent, so a descending sort puts the most urgent notice first.
CREATE TYPE "NoticeSeverity" AS ENUM ('INFO', 'WARNING', 'MAINTENANCE', 'CRITICAL');

-- DropIndex
DROP INDEX "GlobalNotice_publishedAt_expiresAt_id_idx";
DROP INDEX "GlobalNotice_severity_publishedAt_id_idx";
DROP INDEX "GlobalNotice_relatedSeasonId_publishedAt_id_idx";

-- AlterTable
ALTER TABLE "GlobalNotice" DROP COLUMN "relatedSeasonId",
ADD COLUMN "status" "NoticeStatus" NOT NULL DEFAULT 'DRAFT',
ADD COLUMN "maintenanceStartsAt" TIMESTAMPTZ(3),
ADD COLUMN "maintenanceEndsAt" TIMESTAMPTZ(3),
ADD COLUMN "withdrawnAt" TIMESTAMPTZ(3),
ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "createdByAdminId" TEXT,
ADD COLUMN "updatedByAdminId" TEXT;

-- The old severity was free text: a value outside the four is INFO.
ALTER TABLE "GlobalNotice" ALTER COLUMN "severity" DROP DEFAULT;
ALTER TABLE "GlobalNotice" ALTER COLUMN "severity" TYPE "NoticeSeverity" USING (
  CASE WHEN "severity" IN ('WARNING', 'MAINTENANCE', 'CRITICAL') THEN "severity"::"NoticeSeverity" ELSE 'INFO' END
);
ALTER TABLE "GlobalNotice" ALTER COLUMN "severity" SET DEFAULT 'INFO';

-- No row has maintenance times yet, so a maintenance notice cannot stay published.
UPDATE "GlobalNotice" SET "status" = 'PUBLISHED'
WHERE "publishedAt" IS NOT NULL
  AND ("expiresAt" IS NULL OR "expiresAt" > "publishedAt")
  AND "severity" <> 'MAINTENANCE';
UPDATE "GlobalNotice" SET
  "severity" = CASE WHEN "severity" = 'MAINTENANCE' THEN 'INFO' ELSE "severity" END,
  "expiresAt" = CASE WHEN "expiresAt" <= "publishedAt" THEN NULL ELSE "expiresAt" END
WHERE "status" = 'DRAFT';

-- AddCheck
ALTER TABLE "GlobalNotice" ADD CONSTRAINT "GlobalNotice_published_start_check"
  CHECK ("status" = 'DRAFT' OR "publishedAt" IS NOT NULL);
ALTER TABLE "GlobalNotice" ADD CONSTRAINT "GlobalNotice_withdrawn_time_check"
  CHECK (("status" = 'WITHDRAWN') = ("withdrawnAt" IS NOT NULL));
ALTER TABLE "GlobalNotice" ADD CONSTRAINT "GlobalNotice_publication_window_check"
  CHECK ("expiresAt" IS NULL OR "publishedAt" IS NULL OR "expiresAt" > "publishedAt");
ALTER TABLE "GlobalNotice" ADD CONSTRAINT "GlobalNotice_maintenance_times_check"
  CHECK (
    CASE WHEN "severity" = 'MAINTENANCE'
      THEN "maintenanceStartsAt" IS NOT NULL AND "maintenanceEndsAt" IS NOT NULL
        AND "maintenanceStartsAt" < "maintenanceEndsAt"
      ELSE "maintenanceStartsAt" IS NULL AND "maintenanceEndsAt" IS NULL
    END
  );

-- CreateTable
CREATE TABLE "NoticeDismissal" (
    "userId" TEXT NOT NULL,
    "noticeId" TEXT NOT NULL,
    "dismissedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NoticeDismissal_pkey" PRIMARY KEY ("userId","noticeId")
);

-- CreateIndex
CREATE INDEX "NoticeDismissal_noticeId_idx" ON "NoticeDismissal"("noticeId");

-- CreateIndex
CREATE INDEX "GlobalNotice_status_publishedAt_id_idx" ON "GlobalNotice"("status", "publishedAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "GlobalNotice_status_severity_publishedAt_id_idx" ON "GlobalNotice"("status", "severity" DESC, "publishedAt" DESC, "id" DESC);

-- AddForeignKey: null on a row from before this migration; the backoffice always fills both.
ALTER TABLE "GlobalNotice" ADD CONSTRAINT "GlobalNotice_createdByAdminId_fkey" FOREIGN KEY ("createdByAdminId") REFERENCES "AdminAccount"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "GlobalNotice" ADD CONSTRAINT "GlobalNotice_updatedByAdminId_fkey" FOREIGN KEY ("updatedByAdminId") REFERENCES "AdminAccount"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "NoticeDismissal" ADD CONSTRAINT "NoticeDismissal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "UserAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NoticeDismissal" ADD CONSTRAINT "NoticeDismissal_noticeId_fkey" FOREIGN KEY ("noticeId") REFERENCES "GlobalNotice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
