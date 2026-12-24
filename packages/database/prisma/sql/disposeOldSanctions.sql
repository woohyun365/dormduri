-- Deletes sanctions made before the cutoff that are no longer in force, with their participation holds (foreign key
-- cascade), and adds the count to today's DataDisposalRecord row in the same statement. A sanction that has not ended
-- stays; a ban or suspension without an end counts as ended once the member withdrew before the cutoff. A sanction a
-- running registration block names stays too. The worker has no UPDATE grant on the table, which a row lock needs, so the
-- batch takes no row lock; the sweep gate keeps two runs from overlapping.
-- $1 cutoff, $2 limit, $3 task name, $4 now.
WITH target AS (
  SELECT sanction.id, sanction."createdAt" AS basis
  FROM "Sanction" sanction
  WHERE sanction."createdAt" <= $1
    AND (
      sanction."revokedAt" IS NOT NULL
      OR (sanction."endsAt" IS NOT NULL AND sanction."endsAt" <= $4::timestamptz)
      OR (
        sanction."endsAt" IS NULL
        AND (
          sanction.kind NOT IN ('SUSPENSION', 'PERMANENT_BAN')
          OR NOT EXISTS (
            SELECT 1
            FROM "UserAccount" account
            WHERE account.id = sanction."targetUserId"
              AND (account."deletedAt" IS NULL OR account."deletedAt" > $1)
          )
        )
      )
    )
    AND NOT EXISTS (
      SELECT 1
      FROM "RegistrationBlock" block
      WHERE block."sanctionId" = sanction.id
        AND block."blockedUntil" > $4::timestamptz
    )
  ORDER BY sanction."createdAt" ASC, sanction.id ASC
  LIMIT $2::int
), deleted AS (
  DELETE FROM "Sanction" sanction
  USING target
  WHERE sanction.id = target.id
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
