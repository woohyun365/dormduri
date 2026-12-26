-- Deletes identity anchors whose disposeAfter has passed with their succeeded archive jobs (holds go with the
-- anchor; unfinished jobs stay and lose the link until disposeDetachedRetainedIdentityArchiveJobs.sql takes them
-- once they succeed) and adds the anchor count to today's DataDisposalRecord row in the same statement. An anchor whose
-- member a waiting request names stays until the request is done, when the request places a hold on the anchor or may
-- take its email hash for a registration block. $1 now, $2 limit, $3 task name.
WITH target AS (
  SELECT id, "disposeAfter" AS basis
  FROM "RetainedIdentity" anchor
  WHERE "disposeAfter" <= $1
    AND NOT EXISTS (
      SELECT 1
      FROM "SafetyRetentionRequest" request
      WHERE request."targetUserId" = anchor."originalUserId"
        AND request.kind IN ('HOLD_PLACE', 'BLOCK_SETTLE')
    )
  ORDER BY "disposeAfter" ASC, id ASC
  LIMIT $2::int
  FOR UPDATE SKIP LOCKED
), deleted_jobs AS (
  DELETE FROM "ArchiveJob" job
  USING target
  WHERE job."retainedIdentityId" = target.id
    AND job.status = 'SUCCEEDED'
  RETURNING 1
), deleted AS (
  DELETE FROM "RetainedIdentity" identity
  USING target
  WHERE identity.id = target.id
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
SELECT "deletedCount", (SELECT COUNT(*)::int FROM deleted_jobs) AS "deletedArchiveJobCount"
FROM summary;
