-- Session device columns for the member's device list (docs/policies/authentication.md AU-R155). They are shown,
-- never used for access, and hold no raw user agent or IP. Session issue writes all three; the defaults fill rows
-- that test fixtures write directly. Sessions issued before this migration read as an unknown web device last used
-- at their latest update.

-- CreateEnum
CREATE TYPE "AuthSessionClientKind" AS ENUM ('WEB', 'MOBILE');

-- AlterTable
ALTER TABLE "AuthSession" ADD COLUMN     "clientKind" "AuthSessionClientKind" NOT NULL DEFAULT 'WEB',
ADD COLUMN     "deviceName" VARCHAR(64) NOT NULL DEFAULT '알 수 없는 기기',
ADD COLUMN     "lastUsedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "AuthSession" SET "lastUsedAt" = "updatedAt";
