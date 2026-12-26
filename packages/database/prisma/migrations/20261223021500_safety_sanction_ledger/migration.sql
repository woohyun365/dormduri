-- Gives operator action on a member its records (docs/policies/incident-enforcement.md): sanctions, the holds that hide or
-- deactivate a season participation, and the measures that hide a text, with the hidden time on the rows that carry the
-- text. No code writes these tables yet. One explicit transaction keeps a failed run from leaving half of it.
BEGIN;

-- CreateEnum
CREATE TYPE "SanctionKind" AS ENUM ('FEEDBACK', 'WARNING', 'CONTENT_RESTRICTION', 'SUSPENSION', 'PERMANENT_BAN');

-- CreateEnum
CREATE TYPE "SanctionSeverity" AS ENUM ('MINOR', 'MAJOR', 'CRITICAL');

-- CreateEnum
CREATE TYPE "ParticipantVisibilityHoldKind" AS ENUM ('HIDE', 'DEACTIVATE');

-- CreateEnum
CREATE TYPE "ContentMeasureTargetType" AS ENUM ('SEASON_PROFILE_INTRO', 'MATCH_REQUEST_NOTE');

-- CreateEnum
CREATE TYPE "ContentMeasureStatus" AS ENUM ('HIDDEN', 'DELETED', 'RESTORED');

-- AlterTable
ALTER TABLE "MatchRequest" ADD COLUMN     "noteHiddenAt" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "SeasonParticipantProfile" ADD COLUMN     "introHiddenAt" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "SeasonParticipantProfileHistory" ADD COLUMN     "introHiddenAt" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "Sanction" (
    "id" TEXT NOT NULL,
    "targetUserId" TEXT NOT NULL,
    "kind" "SanctionKind" NOT NULL,
    "severity" "SanctionSeverity" NOT NULL,
    "reason" "ReportReason" NOT NULL,
    "reportCaseId" TEXT,
    "seasonId" TEXT,
    "participantId" TEXT,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),
    "revokeReason" TEXT,
    "stepOverrideReason" TEXT,
    "operatorAuditEventId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Sanction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ParticipantVisibilityHold" (
    "id" TEXT NOT NULL,
    "participantId" TEXT NOT NULL,
    "kind" "ParticipantVisibilityHoldKind" NOT NULL,
    "sanctionId" TEXT NOT NULL,
    "placedAt" TIMESTAMPTZ(3) NOT NULL,
    "releasedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ParticipantVisibilityHold_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentMeasure" (
    "id" TEXT NOT NULL,
    "targetUserId" TEXT NOT NULL,
    "targetType" "ContentMeasureTargetType" NOT NULL,
    "targetId" TEXT NOT NULL,
    "seasonId" TEXT,
    "status" "ContentMeasureStatus" NOT NULL DEFAULT 'HIDDEN',
    "reason" "ReportReason" NOT NULL,
    "reportCaseId" TEXT,
    "hiddenAt" TIMESTAMPTZ(3) NOT NULL,
    "deletionDueAt" TIMESTAMPTZ(3) NOT NULL,
    "closedAt" TIMESTAMPTZ(3),
    "operatorAuditEventId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentMeasure_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Sanction_targetUserId_createdAt_id_idx" ON "Sanction"("targetUserId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "Sanction_targetUserId_seasonId_createdAt_id_idx" ON "Sanction"("targetUserId", "seasonId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "ParticipantVisibilityHold_participantId_releasedAt_placedAt_idx" ON "ParticipantVisibilityHold"("participantId", "releasedAt", "placedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ParticipantVisibilityHold_sanctionId_participantId_kind_key" ON "ParticipantVisibilityHold"("sanctionId", "participantId", "kind");

-- CreateIndex
CREATE INDEX "ContentMeasure_targetUserId_createdAt_id_idx" ON "ContentMeasure"("targetUserId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "ContentMeasure_targetUserId_seasonId_createdAt_id_idx" ON "ContentMeasure"("targetUserId", "seasonId", "createdAt", "id");

-- AddForeignKey
ALTER TABLE "ParticipantVisibilityHold" ADD CONSTRAINT "ParticipantVisibilityHold_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "SeasonParticipant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParticipantVisibilityHold" ADD CONSTRAINT "ParticipantVisibilityHold_sanctionId_fkey" FOREIGN KEY ("sanctionId") REFERENCES "Sanction"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A text is hidden by one measure at a time.
CREATE UNIQUE INDEX "ContentMeasure_target_hidden_key" ON "ContentMeasure"("targetType", "targetId")
  WHERE "status" = 'HIDDEN';

-- Feedback, a warning and a permanent ban have no end. A content restriction has one, and a suspension has one unless it
-- is the immediate suspension of a critical violation.
ALTER TABLE "Sanction" ADD CONSTRAINT "Sanction_period_check" CHECK (
  ("endsAt" IS NULL OR "endsAt" > "startsAt")
  AND ("kind" NOT IN ('FEEDBACK', 'WARNING', 'PERMANENT_BAN') OR "endsAt" IS NULL)
  AND ("kind" <> 'CONTENT_RESTRICTION' OR "endsAt" IS NOT NULL)
  AND ("kind" <> 'SUSPENSION' OR "endsAt" IS NOT NULL OR "severity" = 'CRITICAL')
);
ALTER TABLE "Sanction" ADD CONSTRAINT "Sanction_revoke_check" CHECK (
  ("revokedAt" IS NULL) = ("revokeReason" IS NULL)
);
ALTER TABLE "Sanction" ADD CONSTRAINT "Sanction_scope_check" CHECK (
  "participantId" IS NULL OR "seasonId" IS NOT NULL
);

ALTER TABLE "ParticipantVisibilityHold" ADD CONSTRAINT "ParticipantVisibilityHold_release_check" CHECK (
  "releasedAt" IS NULL OR "releasedAt" >= "placedAt"
);

ALTER TABLE "ContentMeasure" ADD CONSTRAINT "ContentMeasure_status_check" CHECK (
  ("status" = 'HIDDEN') = ("closedAt" IS NULL)
  AND "deletionDueAt" > "hiddenAt"
);

-- Only a suspended account has a suspension end.
ALTER TABLE "UserAccount" ADD CONSTRAINT "UserAccount_suspended_until_check" CHECK (
  "status" = 'SUSPENDED' OR "suspendedUntil" IS NULL
);

COMMIT;
