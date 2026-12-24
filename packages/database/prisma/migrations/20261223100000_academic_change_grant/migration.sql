-- An operator opens one academic change of a member in the backoffice (docs/policies/profile-model.md PM-R51, PM-R52): the
-- chance to correct a birth year after the first season registration, the audit name of the action, and the account change
-- it writes. The operator never changes the values, so the academic history keeps the member's own changes only: the enum
-- values and the columns for a change made by an operator, a report or a sanction go, and no code writes or reads them. A
-- row that still holds a removed value fails the cast and stops the migration.
-- Prisma runs the statements one by one, so one explicit transaction keeps a failed run from leaving half of it.
BEGIN;

-- AlterEnum
CREATE TYPE "AcademicIdentityAllowanceResetReason_new" AS ENUM ('INITIAL_CYCLE_ALLOWANCE', 'ACADEMIC_CYCLE_ROLLOVER', 'OPERATOR_GRANT');
ALTER TABLE "UserAcademicIdentityChangeAllowance" ALTER COLUMN "resetReason" TYPE "AcademicIdentityAllowanceResetReason_new"
  USING ("resetReason"::text::"AcademicIdentityAllowanceResetReason_new");
DROP TYPE "AcademicIdentityAllowanceResetReason";
ALTER TYPE "AcademicIdentityAllowanceResetReason_new" RENAME TO "AcademicIdentityAllowanceResetReason";

-- AlterEnum
CREATE TYPE "AcademicIdentityChangeActorType_new" AS ENUM ('USER', 'SYSTEM');
ALTER TABLE "UserAcademicIdentityChangeEvent" ALTER COLUMN "actorType" TYPE "AcademicIdentityChangeActorType_new"
  USING ("actorType"::text::"AcademicIdentityChangeActorType_new");
DROP TYPE "AcademicIdentityChangeActorType";
ALTER TYPE "AcademicIdentityChangeActorType_new" RENAME TO "AcademicIdentityChangeActorType";

-- AlterEnum
CREATE TYPE "AcademicIdentityChangeReason_new" AS ENUM ('USER_CORRECTION', 'ACADEMIC_CYCLE_ALLOWANCE');
ALTER TABLE "UserAcademicIdentityChangeEvent" ALTER COLUMN "reason" TYPE "AcademicIdentityChangeReason_new"
  USING ("reason"::text::"AcademicIdentityChangeReason_new");
DROP TYPE "AcademicIdentityChangeReason";
ALTER TYPE "AcademicIdentityChangeReason_new" RENAME TO "AcademicIdentityChangeReason";

-- AlterEnum
CREATE TYPE "AcademicIdentityChangeSource_new" AS ENUM ('USER_SELF');
ALTER TABLE "UserAcademicIdentityChangeEvent" ALTER COLUMN "source" TYPE "AcademicIdentityChangeSource_new"
  USING ("source"::text::"AcademicIdentityChangeSource_new");
DROP TYPE "AcademicIdentityChangeSource";
ALTER TYPE "AcademicIdentityChangeSource_new" RENAME TO "AcademicIdentityChangeSource";

-- AlterEnum
ALTER TYPE "AccountChangeEventType" ADD VALUE 'ACADEMIC_CHANGE_GRANTED';

-- AlterEnum
ALTER TYPE "AdminAuditAction" ADD VALUE 'USER_ACADEMIC_GRANT';

-- AlterTable: the indexes on the three id columns go with them.
ALTER TABLE "UserAcademicIdentityChangeEvent" DROP COLUMN "approvalReference",
  DROP COLUMN "metadata",
  DROP COLUMN "moderationCaseId",
  DROP COLUMN "reportId",
  DROP COLUMN "sanctionId";

-- AlterTable: one chance at a time. A member who has none keeps 0, the rule before this column.
ALTER TABLE "UserAcademicIdentityChangeAllowance" ADD COLUMN "birthYearCorrectionRemaining" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "UserAcademicIdentityChangeAllowance_birthYearCorrection_check"
  CHECK ("birthYearCorrectionRemaining" IN (0, 1));

COMMIT;
