-- Deletes disposal records whose KST date is older than the cutoff (three years) and adds the count to today's
-- DataDisposalRecord row of this task in the same statement. $1 cutoff, $2 limit, $3 task name, $4 now.
WITH target AS (
  SELECT task, "disposalDate", ("disposalDate"::timestamp AT TIME ZONE 'Asia/Seoul') AS basis
  FROM "DataDisposalRecord"
  WHERE "disposalDate" < ($1::timestamptz AT TIME ZONE 'Asia/Seoul')::date
  ORDER BY "disposalDate" ASC, task ASC
  LIMIT $2::int
  FOR UPDATE SKIP LOCKED
), deleted AS (
  DELETE FROM "DataDisposalRecord" old_record
  USING target
  WHERE old_record.task = target.task
    AND old_record."disposalDate" = target."disposalDate"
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
