-- Deletes notifications a year after they were read, or after they were made when nobody read them, and adds the count
-- to today's DataDisposalRecord row in the same statement; a waiting publish or mail job goes with its notification
-- (foreign key cascade). The worker has no UPDATE grant on the table, which a row lock needs, so the delete checks the
-- read time again: a notification the member reads while the batch waits stays for another year.
-- $1 cutoff, $2 limit, $3 task name, $4 now.
WITH target AS (
  SELECT id, COALESCE("readAt", "createdAt") AS basis
  FROM "UserNotification"
  WHERE "createdAt" <= $1
    AND ("readAt" IS NULL OR "readAt" <= $1)
  ORDER BY "createdAt" ASC, id ASC
  LIMIT $2::int
), deleted AS (
  DELETE FROM "UserNotification" notification
  USING target
  WHERE notification.id = target.id
    AND (notification."readAt" IS NULL OR notification."readAt" <= $1)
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
