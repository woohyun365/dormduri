-- An operator opens one correction of a member's campus or gender in the backoffice, and the member makes it
-- (docs/policies/profile-model.md PM-R171, PM-R172). The member's own correction gets an account change of its own.
-- Prisma runs the statements one by one, so one explicit transaction keeps a failed run from leaving half of it.
BEGIN;

-- AlterEnum
ALTER TYPE "AccountChangeEventType" ADD VALUE 'CAMPUS_CORRECTED';
ALTER TYPE "AccountChangeEventType" ADD VALUE 'GENDER_CORRECTED';

-- AlterTable: one chance at a time. Every member starts with none, the rule before these columns.
ALTER TABLE "UserProfileBasics" ADD COLUMN "campusCorrectionRemaining" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "genderCorrectionRemaining" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "UserProfileBasics_campusCorrection_check" CHECK ("campusCorrectionRemaining" IN (0, 1)),
  ADD CONSTRAINT "UserProfileBasics_genderCorrection_check" CHECK ("genderCorrectionRemaining" IN (0, 1));

COMMIT;
