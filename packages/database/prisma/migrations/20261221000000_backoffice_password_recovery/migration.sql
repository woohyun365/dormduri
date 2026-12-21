-- Operator password recovery (docs/policies/operator-access.md OA-R13 and OA-R14, data-retention.md DR-R6). An operator
-- changes their own password; an owner issues a 15-minute one-time reset code for another operator, and an out-of-band
-- command issues one when no other owner is active. The table keeps only the code hash. Values are only added; no row
-- changes.

-- AlterEnum
ALTER TYPE "AdminSessionRevocationReason" ADD VALUE 'PASSWORD_CHANGED';
ALTER TYPE "AdminSessionRevocationReason" ADD VALUE 'PASSWORD_RESET';

-- AlterEnum
ALTER TYPE "AdminAuditAction" ADD VALUE 'PASSWORD_CHANGE';
ALTER TYPE "AdminAuditAction" ADD VALUE 'PASSWORD_RESET_ISSUE';
ALTER TYPE "AdminAuditAction" ADD VALUE 'PASSWORD_RESET_COMPLETE';
ALTER TYPE "AdminAuditAction" ADD VALUE 'OWNER_REVOKE';

-- CreateTable
CREATE TABLE "AdminPasswordReset" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "issuedByAccountId" TEXT,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "usedAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminPasswordReset_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AdminPasswordReset_codeHash_key" ON "AdminPasswordReset"("codeHash");

-- CreateIndex
CREATE INDEX "AdminPasswordReset_accountId_idx" ON "AdminPasswordReset"("accountId");

-- CreateIndex
CREATE INDEX "AdminPasswordReset_expiresAt_idx" ON "AdminPasswordReset"("expiresAt");

-- AddForeignKey
ALTER TABLE "AdminPasswordReset" ADD CONSTRAINT "AdminPasswordReset_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "AdminAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminPasswordReset" ADD CONSTRAINT "AdminPasswordReset_issuedByAccountId_fkey" FOREIGN KEY ("issuedByAccountId") REFERENCES "AdminAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
