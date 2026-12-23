-- Rebuilds the member notification and its outbox (docs/policies/notification-inbox.md NI-R11~NI-R15, data-retention.md
-- DR-R22): one row is one notification one member received, with who sent it, the event it is about and what it opens;
-- the outbox row holds no content and goes once the event is published. The old rows cannot fill the new required
-- columns, so both tables are dropped with their rows and made again (no release has members yet). The role grants are
-- applied again after the migration as on every deploy. Prisma runs the statements one by one, so one explicit
-- transaction keeps a failed run from leaving half of it.
BEGIN;

-- DropTable
DROP TABLE "NotificationOutboxEvent";

-- DropTable
DROP TABLE "UserNotification";

-- DropEnum
DROP TYPE "NotificationKind";

-- DropEnum
DROP TYPE "NotificationOutboxStatus";

-- CreateEnum
CREATE TYPE "NotificationKind" AS ENUM ('SUPPORT_TICKET_CREATED', 'SUPPORT_TICKET_REPLIED', 'REPORT_RECEIVED', 'CHAT_THREAD_CREATED');

-- CreateEnum
CREATE TYPE "NotificationActorType" AS ENUM ('USER', 'OPERATOR', 'SYSTEM');

-- CreateEnum
CREATE TYPE "NotificationTargetType" AS ENUM ('SUPPORT_TICKET', 'REPORT', 'CHAT_THREAD');

-- CreateEnum
CREATE TYPE "NotificationOutboxStatus" AS ENUM ('PENDING', 'FAILED');

-- CreateTable
CREATE TABLE "UserNotification" (
    "id" TEXT NOT NULL,
    "recipientUserId" TEXT NOT NULL,
    "kind" "NotificationKind" NOT NULL,
    "actorType" "NotificationActorType" NOT NULL,
    "actorUserId" TEXT,
    "sourceEventKey" TEXT NOT NULL,
    "targetType" "NotificationTargetType" NOT NULL,
    "targetId" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "readAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserNotification_pkey" PRIMARY KEY ("id"),
    -- Only a member sender has an account; it turns null when that account is deleted.
    CONSTRAINT "UserNotification_actor_user_check" CHECK ("actorType" = 'USER' OR "actorUserId" IS NULL)
);

-- CreateTable
CREATE TABLE "NotificationOutboxEvent" (
    "id" TEXT NOT NULL,
    "notificationId" TEXT NOT NULL,
    "status" "NotificationOutboxStatus" NOT NULL DEFAULT 'PENDING',
    "availableAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishAttempts" INTEGER NOT NULL DEFAULT 0,
    "lockedAt" TIMESTAMPTZ(3),
    "lockedBy" TEXT,
    "lastError" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotificationOutboxEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "UserNotification_recipientUserId_sourceEventKey_key" ON "UserNotification"("recipientUserId", "sourceEventKey");

-- CreateIndex
CREATE INDEX "UserNotification_recipientUserId_createdAt_id_idx" ON "UserNotification"("recipientUserId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "UserNotification_actorUserId_idx" ON "UserNotification"("actorUserId");

-- CreateIndex
CREATE INDEX "UserNotification_createdAt_id_idx" ON "UserNotification"("createdAt", "id");

-- The unread list and the unread count read only the unread rows of one member. Prisma does not model a partial index,
-- so it lives here only.
CREATE INDEX "UserNotification_recipientUserId_createdAt_id_unread_idx"
  ON "UserNotification"("recipientUserId", "createdAt", "id")
  WHERE "readAt" IS NULL;

-- CreateIndex
CREATE UNIQUE INDEX "NotificationOutboxEvent_notificationId_key" ON "NotificationOutboxEvent"("notificationId");

-- CreateIndex
CREATE INDEX "NotificationOutboxEvent_status_availableAt_createdAt_id_idx" ON "NotificationOutboxEvent"("status", "availableAt", "createdAt", "id");

-- AddForeignKey
ALTER TABLE "UserNotification" ADD CONSTRAINT "UserNotification_recipientUserId_fkey" FOREIGN KEY ("recipientUserId") REFERENCES "UserAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserNotification" ADD CONSTRAINT "UserNotification_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "UserAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationOutboxEvent" ADD CONSTRAINT "NotificationOutboxEvent_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "UserNotification"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
