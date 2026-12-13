-- Deletes the retention cases locked by lockOrphanRetentionCases that still have no hold and no report under this
-- statement's snapshot, and adds the count to today's DataDisposalRecord row in the same statement. A report reference
-- case stays while its report exists. $1 locked case ids, $2 now, $3 task name.
WITH target AS (
  SELECT retention_case.id, retention_case."createdAt" AS basis
  FROM "RetentionCase" retention_case
  WHERE retention_case.id = ANY($1::text[])
    AND NOT EXISTS (
      SELECT 1 FROM "RetainedIdentityHold" hold WHERE hold."retentionCaseId" = retention_case.id
    )
    AND NOT EXISTS (
      SELECT 1 FROM "RetainedVaultObjectHold" hold WHERE hold."retentionCaseId" = retention_case.id
    )
    AND NOT EXISTS (
      SELECT 1
      FROM "ReportCase" report
      WHERE retention_case."sourceTable" = 'ReportCase'
        AND report.id = retention_case."sourceId"
    )
), deleted AS (
  DELETE FROM "RetentionCase" retention_case
  USING target
  WHERE retention_case.id = target.id
  RETURNING target.basis
), summary AS (
  SELECT COUNT(*)::int AS "deletedCount", MIN(basis) AS "oldestBasisAt"
  FROM deleted
), recorded AS (
  INSERT INTO "DataDisposalRecord" AS record
    (task, "disposalDate", "deletedCount", "batchCount", "oldestBasisAt", "lastRunAt", "createdAt", "updatedAt")
  SELECT $3::text, ($2::timestamptz AT TIME ZONE 'Asia/Seoul')::date, "deletedCount", 1, "oldestBasisAt",
    $2::timestamptz, $2::timestamptz, $2::timestamptz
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
