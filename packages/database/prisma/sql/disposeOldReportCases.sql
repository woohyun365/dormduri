-- Deletes closed reports made before the cutoff with their events (foreign key cascade) and the retention case that points
-- at each, and adds the report count to today's DataDisposalRecord row in the same statement. An open report stays until
-- it is closed, and so does one whose case still holds a withdrawn member's records. A case that still carries a hold row
-- is left for the orphan case disposal. A closed report is never opened again, so the batch takes no row lock (the worker
-- has no UPDATE grant on the table, which a row lock needs); the sweep gate keeps two runs from overlapping.
-- $1 cutoff, $2 limit, $3 task name, $4 now, $5 open report statuses.
WITH target AS (
  SELECT report.id, report."createdAt" AS basis
  FROM "ReportCase" report
  WHERE report."createdAt" <= $1
    AND report.status::text <> ALL($5::text[])
    AND NOT EXISTS (
      SELECT 1
      FROM "RetentionCase" retention_case
      JOIN "RetainedIdentityHold" hold ON hold."retentionCaseId" = retention_case.id
      WHERE retention_case."sourceTable" = 'ReportCase'
        AND retention_case."sourceId" = report.id
        AND hold."releasedAt" IS NULL
        AND (hold."holdUntil" IS NULL OR hold."holdUntil" > $4::timestamptz)
    )
  ORDER BY report."createdAt" ASC, report.id ASC
  LIMIT $2::int
), deleted_cases AS (
  DELETE FROM "RetentionCase" retention_case
  USING target
  WHERE retention_case."sourceTable" = 'ReportCase'
    AND retention_case."sourceId" = target.id
    AND NOT EXISTS (
      SELECT 1 FROM "RetainedIdentityHold" hold WHERE hold."retentionCaseId" = retention_case.id
    )
    AND NOT EXISTS (
      SELECT 1 FROM "RetainedVaultObjectHold" hold WHERE hold."retentionCaseId" = retention_case.id
    )
), deleted AS (
  DELETE FROM "ReportCase" report
  USING target
  WHERE report.id = target.id
  RETURNING target.basis
), summary AS (
  SELECT COUNT(*)::int AS "deletedCount", MIN(basis) AS "oldestBasisAt"
  FROM deleted
), recorded AS (
  INSERT INTO "DataDisposalRecord" AS record
    (task, "disposalDate", "deletedCount", "batchCount", "oldestBasisAt", "lastRunAt", "createdAt", "updatedAt")
  SELECT $3::text, ($4::timestamptz AT TIME ZONE 'Asia/Seoul')::date, "deletedCount", 1, "oldestBasisAt",
    $4::timestamptz, $4::timestamptz, $4::timestamptz
  FROM summary
  WHERE "deletedCount" > 0
  ON CONFLICT (task, "disposalDate") DO UPDATE
  SET "deletedCount" = record."deletedCount" + EXCLUDED."deletedCount",
      "batchCount" = record."batchCount" + 1,
      "oldestBasisAt" = LEAST(record."oldestBasisAt", EXCLUDED."oldestBasisAt"),
      "lastRunAt" = EXCLUDED."lastRunAt",
      "updatedAt" = EXCLUDED."updatedAt"
  RETURNING 1
)
SELECT "deletedCount"
FROM summary;
