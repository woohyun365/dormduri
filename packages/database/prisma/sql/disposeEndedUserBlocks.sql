-- Deletes blocks that ended before the cutoff, with their events (foreign key cascade), and adds the count to today's
-- DataDisposalRecord row in the same statement. A block ends when it is lifted or when either member withdraws,
-- whichever comes first. Each way to end reads its own index in deadline order, so a batch does not read every block.
-- Neither time is ever cleared, so the batch takes no row lock (the worker has no UPDATE grant on the table, which a
-- row lock needs); the sweep gate keeps two runs from overlapping.
-- $1 cutoff, $2 limit, $3 task name, $4 now.
WITH ended AS (
  (
    SELECT id, "unblockedAt" AS basis
    FROM "UserBlock"
    WHERE "unblockedAt" <= $1
    ORDER BY "unblockedAt" ASC, id ASC
    LIMIT $2::int
  )
  UNION ALL
  (
    SELECT block.id, blocker."deletedAt" AS basis
    FROM "UserAccount" blocker
    JOIN "UserBlock" block ON block."blockerUserId" = blocker.id
    WHERE blocker."deletedAt" <= $1
    ORDER BY blocker."deletedAt" ASC, blocker.id ASC
    LIMIT $2::int
  )
  UNION ALL
  (
    SELECT block.id, blocked."deletedAt" AS basis
    FROM "UserAccount" blocked
    JOIN "UserBlock" block ON block."blockedUserId" = blocked.id
    WHERE blocked."deletedAt" <= $1
    ORDER BY blocked."deletedAt" ASC, blocked.id ASC
    LIMIT $2::int
  )
), target AS (
  SELECT id, MIN(basis) AS basis
  FROM ended
  GROUP BY id
  ORDER BY MIN(basis) ASC, id ASC
  LIMIT $2::int
), deleted AS (
  DELETE FROM "UserBlock" block
  USING target
  WHERE block.id = target.id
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
