-- An operator replaces a nickname with a temporary one and can take that back (docs/policies/community-safety.md,
-- docs/policies/incident-enforcement.md): the target of the measure, the notices, the audit name of the action and the
-- changes it writes. A nickname change made by an operator names the audit event and the measure, so the columns no code
-- ever wrote for a report, a sanction or an approval go, and their indexes with them.
-- Prisma runs the statements one by one, so one explicit transaction keeps a failed run from leaving half of it.
BEGIN;

-- AlterEnum
ALTER TYPE "AccountChangeEventType" ADD VALUE 'NICKNAME_ENFORCED';
ALTER TYPE "AccountChangeEventType" ADD VALUE 'NICKNAME_RESTORED';

-- AlterEnum
ALTER TYPE "AdminAuditAction" ADD VALUE 'USER_NICKNAME_ENFORCE';

-- AlterEnum
ALTER TYPE "ContentMeasureTargetType" ADD VALUE 'NICKNAME';

-- AlterEnum
ALTER TYPE "DisplayIdentityNicknameChangeReason" ADD VALUE 'ENFORCEMENT_LIFTED';

-- AlterEnum
ALTER TYPE "NotificationKind" ADD VALUE 'NICKNAME_ENFORCED';
ALTER TYPE "NotificationKind" ADD VALUE 'NICKNAME_RESTORED';

-- AlterTable: the indexes on the three id columns go with them.
ALTER TABLE "UserDisplayIdentityNicknameChangeEvent" DROP COLUMN "approvalReference",
DROP COLUMN "metadata",
DROP COLUMN "moderationCaseId",
DROP COLUMN "reportId",
DROP COLUMN "sanctionId",
ADD COLUMN     "contentMeasureId" TEXT,
ADD COLUMN     "operatorAuditEventId" TEXT;

-- An operator's change names its audit event and its measure and no actor; every other change names neither.
ALTER TABLE "UserDisplayIdentityNicknameChangeEvent" ADD CONSTRAINT "UserDisplayIdentityNicknameChangeEvent_operator_check" CHECK (
  ("actorType" = 'ADMIN') = ("operatorAuditEventId" IS NOT NULL)
  AND ("actorType" = 'ADMIN') = ("contentMeasureId" IS NOT NULL)
  AND ("actorType" <> 'ADMIN' OR "actorId" IS NULL)
);

COMMIT;
