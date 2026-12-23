-- Deletes closed support tickets whose retention period has passed and adds the count to today's DataDisposalRecord row in
-- the same statement; the messages go with them (foreign key cascade). Report, block and appeal tickets have a longer
-- period than the others, so each run takes one of the two groups. A closed ticket takes no more messages and no status
-- change, so the batch takes no row lock (the worker has no UPDATE grant on the table, which a row lock needs); the
-- sweep gate keeps two runs from overlapping.
-- $1 cutoff, $2 limit, $3 task name, $4 now, $5 true for the report, block and appeal group.
WITH target AS (
  SELECT id, "closedAt" AS basis
  FROM "SupportTicket"
  WHERE status = 'CLOSED'
    AND "closedAt" <= $1
    AND (category IN ('REPORT_OR_BLOCK', 'APPEAL')) = $5::boolean
  ORDER BY "closedAt" ASC, id ASC
  LIMIT $2::int
), deleted AS (
  DELETE FROM "SupportTicket" ticket
  USING target
  WHERE ticket.id = target.id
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
