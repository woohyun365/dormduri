-- Drops the member-wide campaign and the operator alert tables: no code creates or reads a row (docs/policies/notification-inbox.md).
-- Any row goes with its table and is not kept elsewhere; a restore needs a backup. Prisma runs the statements one by one, so one
-- explicit transaction keeps a failed run from leaving half of it.
BEGIN;

-- DropTable
DROP TABLE "NotificationCampaign";

-- DropTable
DROP TABLE "OperatorAlert";

-- DropEnum
DROP TYPE "NotificationCampaignStatus";

-- DropEnum
DROP TYPE "OperatorAlertStatus";

-- DropEnum
DROP TYPE "OperatorAlertCategory";

-- DropEnum
DROP TYPE "OperatorAlertSeverity";

COMMIT;
