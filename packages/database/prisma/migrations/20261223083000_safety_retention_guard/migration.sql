-- Keeps the retained rows of a withdrawn member while a report about that member is open, and the email of a withdrawn
-- account that cannot open a new account yet (docs/policies/data-retention.md, docs/policies/incident-enforcement.md).
-- Two new tables only: no existing row changes. One explicit transaction keeps a failed run from leaving half of it.
BEGIN;

-- CreateEnum
CREATE TYPE "SafetyRetentionRequestKind" AS ENUM ('HOLD_PLACE');

-- CreateEnum
CREATE TYPE "RegistrationBlockReason" AS ENUM ('PENDING_DECISION', 'SUSPENSION', 'PERMANENT_BAN');

-- CreateTable
CREATE TABLE "SafetyRetentionRequest" (
    "id" TEXT NOT NULL,
    "kind" "SafetyRetentionRequestKind" NOT NULL,
    "targetUserId" TEXT NOT NULL,
    "reportCaseId" TEXT NOT NULL,
    "requestedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "SafetyRetentionRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegistrationBlock" (
    "id" TEXT NOT NULL,
    "emailHash" TEXT NOT NULL,
    "hmacKeyVersion" TEXT NOT NULL,
    "withdrawnUserId" TEXT NOT NULL,
    "reason" "RegistrationBlockReason" NOT NULL,
    "sanctionId" TEXT,
    "blockedUntil" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RegistrationBlock_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SafetyRetentionRequest_targetUserId_kind_idx" ON "SafetyRetentionRequest"("targetUserId", "kind");

-- CreateIndex
CREATE INDEX "SafetyRetentionRequest_requestedAt_id_idx" ON "SafetyRetentionRequest"("requestedAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "SafetyRetentionRequest_kind_reportCaseId_key" ON "SafetyRetentionRequest"("kind", "reportCaseId");

-- CreateIndex
CREATE UNIQUE INDEX "RegistrationBlock_withdrawnUserId_key" ON "RegistrationBlock"("withdrawnUserId");

-- CreateIndex
CREATE INDEX "RegistrationBlock_emailHash_blockedUntil_idx" ON "RegistrationBlock"("emailHash", "blockedUntil");

-- CreateIndex
CREATE INDEX "RegistrationBlock_blockedUntil_id_idx" ON "RegistrationBlock"("blockedUntil", "id");

-- A block names the sanction it follows, and only a block that waits for a decision has none.
ALTER TABLE "RegistrationBlock" ADD CONSTRAINT "RegistrationBlock_sanction_check" CHECK (
  ("reason" = 'PENDING_DECISION') = ("sanctionId" IS NULL)
);

COMMIT;
