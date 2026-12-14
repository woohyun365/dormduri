-- Deletes deletion archive jobs that succeeded after their identity anchor was disposed, and adds the count to today's
-- DataDisposalRecord row in the same statement. The anchor statement deletes the jobs that had succeeded by then; a
-- job still waiting or retrying lost the link (foreign key SET NULL), stays while it is unfinished and is due here
-- once it succeeds. $1 now, $2 limit, $3 task name.
WITH target AS (
  SELECT id, COALESCE("lastSucceededAt", "updatedAt") AS basis
  FROM "ArchiveJob"
  WHERE "retainedIdentityId" IS NULL
    AND status = 'SUCCEEDED'
  ORDER BY "lastSucceededAt" ASC, id ASC
  LIMIT $2::int
  FOR UPDATE SKIP LOCKED
), deleted AS (
  DELETE FROM "ArchiveJob" job
  USING target
  WHERE job.id = target.id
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
