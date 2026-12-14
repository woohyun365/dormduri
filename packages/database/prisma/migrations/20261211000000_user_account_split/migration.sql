-- Phase A5 (D-ADB2·D-ADB3·D-ADB10): the account row becomes "UserAccount" with status and kind, the password hash moves to
-- "UserPasswordCredential" and gender·campus to the profile basics table "UserProfileBasics". The table is renamed so every
-- foreign key that points at the account row keeps its rows and its constraint name.

-- CreateEnum
CREATE TYPE "UserAccountStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'BANNED');

-- CreateEnum
CREATE TYPE "UserAccountKind" AS ENUM ('MEMBER', 'SYNTHETIC_UNATTENDED', 'SYNTHETIC_OWNER_CHECK');

-- CreateEnum
CREATE TYPE "AccountChangeEventType" AS ENUM ('ACCOUNT_CREATED', 'PASSWORD_CHANGED', 'PASSWORD_RESET', 'DELETION_REQUESTED', 'SYNTHETIC_ACCOUNT_CREATED', 'SYNTHETIC_PASSWORD_RESET');

-- CreateEnum
CREATE TYPE "AccountChangeActorType" AS ENUM ('USER', 'SYSTEM');

-- RenameTable
ALTER TABLE "User" RENAME TO "UserAccount";
ALTER TABLE "UserAccount" RENAME CONSTRAINT "User_pkey" TO "UserAccount_pkey";
ALTER INDEX "User_emailNormalized_key" RENAME TO "UserAccount_emailNormalized_key";

-- AlterTable: every existing account is a member in the normal state (A5 has no status write).
ALTER TABLE "UserAccount"
    ADD COLUMN "status" "UserAccountStatus" NOT NULL DEFAULT 'ACTIVE',
    ADD COLUMN "suspendedUntil" TIMESTAMPTZ(3),
    ADD COLUMN "kind" "UserAccountKind" NOT NULL DEFAULT 'MEMBER';

-- CreateTable
CREATE TABLE "UserPasswordCredential" (
    "userId" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "passwordChangedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserPasswordCredential_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "UserProfileBasics" (
    "userId" TEXT NOT NULL,
    "gender" "Gender" NOT NULL,
    "campus" "Campus" NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserProfileBasics_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "AccountChangeEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "AccountChangeEventType" NOT NULL,
    "actorType" "AccountChangeActorType" NOT NULL,
    "actorUserId" TEXT,
    "reason" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccountChangeEvent_pkey" PRIMARY KEY ("id")
);

-- MoveData: a deleted account keeps no credential (its hash was already the deletion tombstone); every account keeps
-- its gender and campus.
INSERT INTO "UserPasswordCredential" ("userId", "passwordHash", "createdAt", "updatedAt")
SELECT "id", "passwordHash", "createdAt", "updatedAt" FROM "UserAccount" WHERE "deletedAt" IS NULL;

INSERT INTO "UserProfileBasics" ("userId", "gender", "campus", "createdAt", "updatedAt")
SELECT "id", "gender", "campus", "createdAt", "updatedAt" FROM "UserAccount";

-- AlterTable
ALTER TABLE "UserAccount" DROP COLUMN "passwordHash", DROP COLUMN "gender", DROP COLUMN "campus";

-- CreateIndex
CREATE INDEX "AccountChangeEvent_userId_createdAt_idx" ON "AccountChangeEvent"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "AccountChangeEvent_type_createdAt_idx" ON "AccountChangeEvent"("type", "createdAt");

-- AddForeignKey
ALTER TABLE "UserPasswordCredential" ADD CONSTRAINT "UserPasswordCredential_userId_fkey" FOREIGN KEY ("userId") REFERENCES "UserAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserProfileBasics" ADD CONSTRAINT "UserProfileBasics_userId_fkey" FOREIGN KEY ("userId") REFERENCES "UserAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountChangeEvent" ADD CONSTRAINT "AccountChangeEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "UserAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
