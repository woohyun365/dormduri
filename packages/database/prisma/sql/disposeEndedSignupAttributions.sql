-- Deletes the signup source of a member one year after the signup, and of a withdrawn member at once whatever its age: the
-- withdrawal deletes it, and this finds the row an older API or a late write left (docs/policies/data-retention.md
-- DR-R30). It adds the count to today's DataDisposalRecord row in the same statement.
-- $1 cutoff, $2 limit, $3 task name, $4 now.
WITH target AS (
  SELECT attribution."userId", LEAST(attribution."createdAt", account."deletedAt") AS basis
  FROM "SignupAttribution" attribution
  JOIN "UserAccount" account ON account.id = attribution."userId"
  WHERE attribution."createdAt" < $1::timestamptz
    OR account."deletedAt" IS NOT NULL
  ORDER BY attribution."createdAt" ASC, attribution."userId" ASC
  LIMIT $2::int
), deleted AS (
  DELETE FROM "SignupAttribution" attribution
  USING target
  WHERE attribution."userId" = target."userId"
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
