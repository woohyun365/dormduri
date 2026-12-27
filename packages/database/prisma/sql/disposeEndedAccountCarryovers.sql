-- @param {DateTime} $1:now
-- @param {Int} $2:limit
-- @param {String} $3:task
-- @param {DateTime} $4:measuresSince
-- @param {String} $5:withdrawnUserId?
-- Deletes the links from withdrawn accounts to the account signed up again that reached their end or have nothing left to
-- carry, with the email hash they kept, and adds the count to today's DataDisposalRecord row in the same statement. This
-- is where the records that keep a link are listed for a row that exists (docs/policies/data-retention.md DR-R27);
-- account-lifecycle/ports asks their owners the same when a member withdraws. Only the sweep deletes these rows, so the
-- batch takes no row lock; the sweep gate keeps two runs from overlapping.
-- $1 now, $2 limit, $3 task name, $4 measures made before this no longer count, $5 one withdrawn account or null for all.
WITH target AS (
  SELECT carryover.id, LEAST(carryover."keepUntil", $1::timestamptz) AS basis
  FROM "AccountCarryover" carryover
  WHERE ($5::text IS NULL OR carryover."withdrawnUserId" = $5::text)
    AND (
      carryover."keepUntil" <= $1::timestamptz
      OR NOT (
        EXISTS (
          SELECT 1 FROM "Sanction" sanction
          WHERE sanction."targetUserId" = carryover."withdrawnUserId"
            AND sanction.kind <> 'FEEDBACK'
            AND sanction."revokedAt" IS NULL
            AND sanction."createdAt" >= $4::timestamptz
        )
        OR EXISTS (
          SELECT 1 FROM "ContentMeasure" measure
          WHERE measure."targetUserId" = carryover."withdrawnUserId"
            AND measure.status IN ('HIDDEN', 'DELETED')
            AND measure."createdAt" >= $4::timestamptz
        )
        OR EXISTS (
          SELECT 1 FROM "ReportCase" report
          WHERE report."targetUserId" = carryover."withdrawnUserId"
            AND report."closedAt" IS NULL
        )
        OR EXISTS (
          SELECT 1 FROM "UserBlock" block
          JOIN "UserAccount" blocker ON blocker.id = block."blockerUserId"
          WHERE block."blockedUserId" = carryover."withdrawnUserId"
            AND block."carriedFromBlockId" IS NULL
            AND block."unblockedAt" IS NULL
            AND blocker."deletedAt" IS NULL
        )
        OR EXISTS (
          SELECT 1 FROM "SeasonParticipant" participant
          JOIN "Season" season ON season.id = participant."seasonId"
          WHERE participant."userId" = carryover."withdrawnUserId"
            AND (participant."participantStatus" = 'WITHDRAWN' OR participant."participationIntent" = 'DECLINED')
            AND season."seasonEndDate" >= ($1::timestamptz AT TIME ZONE 'Asia/Seoul')::date
        )
      )
    )
  ORDER BY carryover."keepUntil" ASC, carryover.id ASC
  LIMIT $2::int
), deleted AS (
  DELETE FROM "AccountCarryover" carryover
  USING target
  WHERE carryover.id = target.id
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
