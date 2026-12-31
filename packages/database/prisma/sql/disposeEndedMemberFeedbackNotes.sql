-- Deletes the notes of feedback periods whose last day is older than the cutoff (one year) and adds the count to today's
-- DataDisposalRecord row in the same statement. The periods and their counts stay
-- (docs/policies/data-retention.md DR-R31). $1 cutoff, $2 limit, $3 task name, $4 now.
WITH target AS (
  SELECT note.id, (period."endsOn"::timestamp AT TIME ZONE 'Asia/Seoul') AS basis
  FROM "MemberFeedbackPeriod" period
  JOIN "MemberFeedbackNote" note ON note."periodId" = period.id
  WHERE period."endsOn" < ($1::timestamptz AT TIME ZONE 'Asia/Seoul')::date
  ORDER BY period."endsOn" ASC, note.id ASC
  LIMIT $2::int
), deleted AS (
  DELETE FROM "MemberFeedbackNote" note
  USING target
  WHERE note.id = target.id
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
