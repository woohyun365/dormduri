-- Deletes the withdrawn accounts locked by lockEndedUserAccounts and adds the count to today's DataDisposalRecord row in
-- the same statement. The records of the account go by foreign key cascade; the notice mails name it without a foreign
-- key, so they are deleted here. $1 locked account ids, $2 now, $3 task name.
WITH deleted_mails AS (
  DELETE FROM "AuthMailOutboxEvent" mail
  WHERE mail."targetUserId" = ANY($1::text[])
  RETURNING 1
), deleted AS (
  DELETE FROM "UserAccount" account
  WHERE account.id = ANY($1::text[])
    AND account."deletedAt" IS NOT NULL
  RETURNING account."deletedAt" AS basis
), summary AS (
  SELECT COUNT(*)::int AS "deletedCount", MIN(basis) AS "oldestBasisAt"
  FROM deleted
), recorded AS (
  INSERT INTO "DataDisposalRecord" AS record
    (task, "disposalDate", "deletedCount", "batchCount", "oldestBasisAt", "lastRunAt", "createdAt", "updatedAt")
  SELECT $3::text, ($2::timestamptz AT TIME ZONE 'Asia/Seoul')::date, "deletedCount", 1, "oldestBasisAt",
    $2::timestamptz, $2::timestamptz, $2::timestamptz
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
