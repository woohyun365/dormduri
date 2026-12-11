-- Revision notice mail of approved significant legal versions (docs/policies/legal-basis.md LB-R10). The user API
-- queues one auth mail per member and one notice row per version in a single transaction; the row keeps the member
-- count, and the outbox rows of that transaction are the members it went to. The backoffice no longer refuses a
-- significant version while members exist, so the member count view it read goes away.

-- AlterEnum
ALTER TYPE "AuthMailKind" ADD VALUE 'LEGAL_REVISION_NOTICE';

-- CreateTable
CREATE TABLE "LegalRevisionNotice" (
    "legalVersionId" TEXT NOT NULL,
    "recipientCount" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LegalRevisionNotice_pkey" PRIMARY KEY ("legalVersionId")
);

-- AddForeignKey
ALTER TABLE "LegalRevisionNotice" ADD CONSTRAINT "LegalRevisionNotice_legalVersionId_fkey" FOREIGN KEY ("legalVersionId") REFERENCES "LegalDocumentVersion"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "LegalRevisionNotice"
  ADD CONSTRAINT "LegalRevisionNotice_recipientCount_check"
  CHECK ("recipientCount" >= 0);

-- The member count the backoffice significant-version check read (legal version model migration).
DROP VIEW "LegalNoticeRecipientCount";
