-- $1 cutoff, $2 limit, $3 task name, $4 now. The DataDisposalRecord row is updated in the same statement.
WITH target AS (
  SELECT id, COALESCE("revokedAt", "expiresAt") AS basis
  FROM "AuthSession"
  WHERE "expiresAt" < $1
     OR "revokedAt" < $1
  ORDER BY COALESCE("revokedAt", "expiresAt") ASC, id ASC
  LIMIT $2::int
), deleted AS (
  DELETE FROM "AuthSession" session
  USING target
  WHERE session.id = target.id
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
