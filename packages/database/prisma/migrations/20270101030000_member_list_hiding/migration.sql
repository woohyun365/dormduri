-- Keeps when a member took a closed ticket out of their list or a notification out of their inbox
-- (docs/policies/support-communication.md SC-R9, docs/policies/notification-inbox.md NI-R20). Two nullable columns without a
-- default: no row is rewritten, and the APIs of the release before keep working without them.
BEGIN;

-- AlterTable
ALTER TABLE "SupportTicket" ADD COLUMN "hiddenAt" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "UserNotification" ADD COLUMN "hiddenAt" TIMESTAMPTZ(3);

COMMIT;
