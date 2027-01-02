-- A season gets the dates of its four periods: matching ends, residence starts and the semester ends on a day of the
-- season, and the earliest room selection day is the day members are told about. A term without matching has no end of
-- matching (docs/architecture/data/campus-season-and-dormitory-operation-schema.md). Every column may stay empty, so the
-- code before this migration still writes its rows.
-- A notice can be pinned to the home of the members. Every notice starts unpinned.
-- Prisma runs the statements one by one, so one explicit transaction keeps a failed run from leaving half of it: a season
-- whose dates cannot be filled in order fails a CHECK below and nothing changes. `prisma migrate deploy` then reports only
-- an aborted transaction; the PostgreSQL log names the constraint.
BEGIN;

-- AlterEnum: an operator makes a season or changes one.
ALTER TYPE "AdminAuditAction" ADD VALUE 'SEASON_CREATE';
ALTER TYPE "AdminAuditAction" ADD VALUE 'SEASON_UPDATE';
ALTER TYPE "AdminAuditTargetType" ADD VALUE 'SEASON';

-- AlterTable
ALTER TABLE "GlobalNotice" ADD COLUMN "showsOnHome" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Season" ADD COLUMN "matchingEndDate" DATE,
  ADD COLUMN "firstRoomSelectionDate" DATE,
  ADD COLUMN "residenceStartDate" DATE,
  ADD COLUMN "semesterEndDate" DATE;

-- Until now matching ended on the last room selection day of the operated dormitories, and the season on its end date. A
-- season without an operated dormitory gets an end of the semester but no start of residence, which the CHECK refuses.
UPDATE "Season" AS season
SET "matchingEndDate" = operated."lastDate",
    "residenceStartDate" = operated."lastDate" + 1,
    "semesterEndDate" = season."seasonEndDate"
FROM (
  SELECT every_season."id", max(operation."roomSelectionDate") AS "lastDate"
  FROM "Season" AS every_season
  LEFT JOIN "SeasonDormitoryOperation" AS operation
    ON operation."seasonId" = every_season."id" AND operation."isOperated"
  GROUP BY every_season."id"
) AS operated
WHERE operated."id" = season."id";

-- The order of the dates. A row without the new dates passes all three.
ALTER TABLE "Season" ADD CONSTRAINT "Season_matching_dates_check" CHECK (
    "matchingEndDate" IS NULL
    OR ("preparationStartDate" <= "matchingStartDate"
      AND "matchingStartDate" <= "matchingEndDate"
      AND "matchingEndDate" < "residenceStartDate")
  ),
  ADD CONSTRAINT "Season_first_room_selection_check" CHECK (
    "firstRoomSelectionDate" IS NULL
    OR ("matchingEndDate" IS NOT NULL
      AND "firstRoomSelectionDate" BETWEEN "matchingStartDate" AND "matchingEndDate")
  ),
  ADD CONSTRAINT "Season_term_dates_check" CHECK (
    ("residenceStartDate" IS NULL AND "semesterEndDate" IS NULL
      AND "matchingEndDate" IS NULL AND "firstRoomSelectionDate" IS NULL)
    OR ("residenceStartDate" IS NOT NULL AND "semesterEndDate" IS NOT NULL
      AND "preparationStartDate" < "residenceStartDate"
      AND "matchingStartDate" < "residenceStartDate"
      AND "residenceStartDate" < "semesterEndDate")
  );

-- CreateIndex: the seasons of a campus do not overlap, so two of them cannot start preparing on one day.
CREATE UNIQUE INDEX "Season_campusCode_preparationStartDate_key" ON "Season"("campusCode", "preparationStartDate");

COMMIT;
