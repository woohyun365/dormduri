-- Deletes registration blocks that have ended, with the email hash they kept, and adds the count to today's
-- DataDisposalRecord row in the same statement. A block row is written once and never updated, so the batch takes no row
-- lock (the worker has no UPDATE grant on the table, which a row lock needs); the sweep gate keeps two runs from
-- overlapping. $1 now, $2 limit, $3 task name.
WITH target AS (
  SELECT id, "blockedUntil" AS basis
  FROM "RegistrationBlock"
  WHERE "blockedUntil" <= $1
  ORDER BY "blockedUntil" ASC, id ASC
  LIMIT $2::int
), deleted AS (
  DELETE FROM "RegistrationBlock" block
  USING target
  WHERE block.id = target.id
  RETURNING target.basis
), summary AS (
  SELECT COUNT(*)::int AS "deletedCount", MIN(basis) AS "oldestBasisAt"
  FROM deleted
), recorded AS (
  INSERT INTO "DataDisposalRecord" AS record
    (task, "disposalDate", "deletedCount", "batchCount", "oldestBasisAt", "lastRunAt", "createdAt", "updatedAt")
  SELECT $3::text, ($1::timestamptz AT TIME ZONE 'Asia/Seoul')::date, "deletedCount", 1, "oldestBasisAt",
    $1::timestamptz, $1::timestamptz, $1::timestamptz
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
