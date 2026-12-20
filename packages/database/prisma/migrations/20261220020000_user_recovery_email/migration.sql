-- Recovery email and find-email (docs/policies/authentication.md AU-R159~AU-R162, data-retention.md DR-R25). A member may
-- register one address outside the school mail domain, after a code mailed to it, to learn the sign-in email later.
-- The row is the auth-owned contact for recovery, removed when the member deletes it or withdraws. The two code
-- purposes and their mail kinds are new values; no existing row changes.

-- AlterEnum
ALTER TYPE "VerificationCodePurpose" ADD VALUE 'RECOVERY_EMAIL';
ALTER TYPE "VerificationCodePurpose" ADD VALUE 'FIND_EMAIL';

-- AlterEnum
ALTER TYPE "AuthMailKind" ADD VALUE 'RECOVERY_EMAIL_VERIFICATION';
ALTER TYPE "AuthMailKind" ADD VALUE 'FIND_EMAIL_VERIFICATION';

-- CreateTable
CREATE TABLE "UserRecoveryEmail" (
    "userId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailNormalized" TEXT NOT NULL,
    "verifiedAt" TIMESTAMPTZ(3) NOT NULL,
    "consentedAt" TIMESTAMPTZ(3) NOT NULL,
    "consentPrivacyPolicyVersionId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserRecoveryEmail_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE UNIQUE INDEX "UserRecoveryEmail_emailNormalized_key" ON "UserRecoveryEmail"("emailNormalized");

-- CreateIndex
CREATE INDEX "UserRecoveryEmail_consentPrivacyPolicyVersionId_idx" ON "UserRecoveryEmail"("consentPrivacyPolicyVersionId");

-- AddForeignKey
ALTER TABLE "UserRecoveryEmail" ADD CONSTRAINT "UserRecoveryEmail_userId_fkey" FOREIGN KEY ("userId") REFERENCES "UserAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey: the consent proof names a published privacy policy version, which is never deleted (legal-basis LB-R6).
ALTER TABLE "UserRecoveryEmail" ADD CONSTRAINT "UserRecoveryEmail_consentPrivacyPolicyVersionId_fkey" FOREIGN KEY ("consentPrivacyPolicyVersionId") REFERENCES "LegalDocumentVersion"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
