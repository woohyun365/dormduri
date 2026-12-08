-- Reconsent gate columns (docs/policies/authentication.md AU-R156, legal-basis LB-R11). Sign-in and renewal store
-- whether the member owes reconsent and when the next approved version that asks again takes effect; the request
-- guard checks again only after that time. Sessions issued before this migration are due at once, so their first
-- request after it checks the member.

-- AlterTable
ALTER TABLE "AuthSession" ADD COLUMN     "reconsentCheckAt" TIMESTAMPTZ(3),
ADD COLUMN     "reconsentRequired" BOOLEAN NOT NULL DEFAULT false;

UPDATE "AuthSession" SET "reconsentCheckAt" = CURRENT_TIMESTAMP WHERE "revokedAt" IS NULL;
