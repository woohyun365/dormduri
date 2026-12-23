-- The mail copy of an operator's answer, resolution and close waits here until the user API sends it
-- (docs/policies/notification-inbox.md NI-R17, support-communication.md SC-R5). The row holds no address and no text and is
-- deleted once the mail went, was not wanted, or was given up.

-- CreateTable
CREATE TABLE "NotificationMailOutboxEvent" (
    "id" TEXT NOT NULL,
    "notificationId" TEXT NOT NULL,
    "availableAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sendAttempts" INTEGER NOT NULL DEFAULT 0,
    "lockedAt" TIMESTAMPTZ(3),
    "lockedBy" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotificationMailOutboxEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "NotificationMailOutboxEvent_notificationId_key" ON "NotificationMailOutboxEvent"("notificationId");

-- CreateIndex
CREATE INDEX "NotificationMailOutboxEvent_availableAt_createdAt_id_idx" ON "NotificationMailOutboxEvent"("availableAt", "createdAt", "id");

-- AddForeignKey
ALTER TABLE "NotificationMailOutboxEvent" ADD CONSTRAINT "NotificationMailOutboxEvent_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "UserNotification"("id") ON DELETE CASCADE ON UPDATE CASCADE;
