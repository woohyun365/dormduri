-- Deletes vault objects whose disposeAfter has passed (holds go with them) and adds the count to today's
-- DataDisposalRecord row in the same statement. An object of a member a waiting hold request names stays until the
-- request is done. $1 now, $2 limit, $3 task name.
WITH target AS (
  SELECT id, "disposeAfter" AS basis
  FROM "RetainedVaultObject" held_object
  WHERE "disposeAfter" <= $1
    AND NOT EXISTS (
      SELECT 1
      FROM "RetainedIdentity" anchor
      JOIN "SafetyRetentionRequest" request ON request."targetUserId" = anchor."originalUserId"
      WHERE anchor.id = held_object."subjectRetainedIdentityId"
        AND request.kind = 'HOLD_PLACE'
    )
  ORDER BY "disposeAfter" ASC, id ASC
  LIMIT $2::int
  FOR UPDATE SKIP LOCKED
), deleted AS (
  DELETE FROM "RetainedVaultObject" object
  USING target
  WHERE object.id = target.id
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
