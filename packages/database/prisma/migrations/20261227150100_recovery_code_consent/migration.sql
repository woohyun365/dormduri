-- Whether the member agreed to the optional consent when a recovery email code was asked for (docs/policies/authentication.md
-- AU-R159). Saving a first address reads it from the code. A code sent before this column has no answer, so it counts as
-- not agreed and the member agrees again.

-- AlterTable
ALTER TABLE "VerificationCode" ADD COLUMN "recoveryEmailConsent" BOOLEAN NOT NULL DEFAULT false;
