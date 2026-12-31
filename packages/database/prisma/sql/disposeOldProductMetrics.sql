-- Deletes product metric rows three years after the first day of the day or week they count, and adds the count to
-- today's DataDisposalRecord row in the same statement (docs/policies/data-retention.md DR-R29). The three tables share
-- one limit, the oldest first. Old rows are never updated, so the row address found here still holds in the statement.
-- $1 cutoff, $2 limit, $3 task name, $4 now.
WITH target AS (
  SELECT source, address, "startsOn"
  FROM (
    SELECT 'count' AS source, ctid AS address, "startsOn" FROM "ProductMetricCount"
    UNION ALL
    SELECT 'cohort', ctid, "startsOn" FROM "ProductMetricCohort"
    UNION ALL
    SELECT 'period', ctid, "startsOn" FROM "ProductMetricPeriod"
  ) old
  WHERE "startsOn" <= ($1::timestamptz AT TIME ZONE 'Asia/Seoul')::date
  ORDER BY "startsOn" ASC
  LIMIT $2::int
), deleted_count AS (
  DELETE FROM "ProductMetricCount" total
  USING target
  WHERE target.source = 'count' AND total.ctid = target.address
  RETURNING target."startsOn"
), deleted_cohort AS (
  DELETE FROM "ProductMetricCohort" cohort
  USING target
  WHERE target.source = 'cohort' AND cohort.ctid = target.address
  RETURNING target."startsOn"
), deleted_period AS (
  DELETE FROM "ProductMetricPeriod" period
  USING target
  WHERE target.source = 'period' AND period.ctid = target.address
  RETURNING target."startsOn"
), summary AS (
  SELECT COUNT(*)::int AS "deletedCount",
    MIN("startsOn"::timestamp AT TIME ZONE 'Asia/Seoul') AS "oldestBasisAt"
  FROM (
    SELECT "startsOn" FROM deleted_count
    UNION ALL
    SELECT "startsOn" FROM deleted_cohort
    UNION ALL
    SELECT "startsOn" FROM deleted_period
  ) deleted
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
