-- Deletes verification code mail rows 90 days after delivery ended (after expiry when it never ended) and adds the
-- count to today's DataDisposalRecord row in the same statement. Other mail kinds go with the account row.
-- $1 cutoff, $2 limit, $3 task name, $4 now.
WITH target AS (
  SELECT id, COALESCE("completedAt", "expiresAt") AS basis
  FROM "AuthMailOutboxEvent"
  WHERE "mailKind" IN ('SIGNUP_VERIFICATION', 'PASSWORD_RESET_VERIFICATION', 'PASSWORD_CHANGE_VERIFICATION',
    'RECOVERY_EMAIL_VERIFICATION', 'FIND_EMAIL_VERIFICATION')
    AND ("completedAt" < $1 OR ("completedAt" IS NULL AND "expiresAt" < $1))
  ORDER BY COALESCE("completedAt", "expiresAt") ASC, id ASC
  LIMIT $2::int
), deleted AS (
  DELETE FROM "AuthMailOutboxEvent" mail
  USING target
  WHERE mail.id = target.id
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
