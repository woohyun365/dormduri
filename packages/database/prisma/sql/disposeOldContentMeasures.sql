-- Deletes content measures made before the cutoff and adds the count to today's DataDisposalRecord row in the same
-- statement. The worker has no UPDATE grant on the table, which a row lock needs, so the batch takes no row lock; the
-- sweep gate keeps two runs from overlapping. $1 cutoff, $2 limit, $3 task name, $4 now.
WITH target AS (
  SELECT id, "createdAt" AS basis
  FROM "ContentMeasure"
  WHERE "createdAt" <= $1
  ORDER BY "createdAt" ASC, id ASC
  LIMIT $2::int
), deleted AS (
  DELETE FROM "ContentMeasure" measure
  USING target
  WHERE measure.id = target.id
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
