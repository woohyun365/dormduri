-- Support tickets and FAQ for the member API (docs/policies/support-communication.md SC-R3): the personal data request
-- category, the landing FAQ surface, when a ticket last changed status, the FAQ article it came from, and the admin audit
-- event behind an operator message. An API version before this one keeps writing tickets: every new column has a default
-- or is empty. The first FAQ rows come in the next migration, because PostgreSQL does not use an enum value in the
-- transaction that adds it.

-- AlterEnum
ALTER TYPE "SupportTicketCategory" ADD VALUE 'PRIVACY_REQUEST';

-- AlterEnum
ALTER TYPE "SupportFaqSurface" ADD VALUE 'LANDING';

-- AlterTable
ALTER TABLE "SupportTicket" ADD COLUMN "statusChangedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN "sourceFaqArticleId" TEXT;

-- The last write of an existing ticket is the closest known time of its status.
UPDATE "SupportTicket" SET "statusChangedAt" = "updatedAt";

-- AlterTable
ALTER TABLE "SupportTicketMessage" ADD COLUMN "operatorAuditEventId" TEXT;

-- CreateIndex
CREATE INDEX "SupportTicket_status_statusChangedAt_id_idx" ON "SupportTicket"("status", "statusChangedAt", "id");

-- CreateIndex
CREATE INDEX "SupportTicket_sourceFaqArticleId_createdAt_idx" ON "SupportTicket"("sourceFaqArticleId", "createdAt");

-- AddForeignKey
ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_sourceFaqArticleId_fkey" FOREIGN KEY ("sourceFaqArticleId") REFERENCES "SupportFaqArticle"("id") ON DELETE SET NULL ON UPDATE CASCADE;
