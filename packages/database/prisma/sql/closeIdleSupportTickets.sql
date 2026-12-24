-- Closes tickets that waited for the member since the cutoff without a member message (docs/policies/support-communication.md
-- SC-R2). A member message moves the status out of these two, and every status write stamps "statusChangedAt", so the
-- stamp is when the wait began. A ticket another write holds is left for the next run. A resolved ticket keeps the time
-- it was resolved: its retention period counts from there. An appeal that waits for the member is left open: an operator
-- decides it with what there is.
-- $1 now, $2 cutoff, $3 limit.
WITH target AS (
  SELECT id
  FROM "SupportTicket"
  WHERE status IN ('WAITING_USER', 'RESOLVED')
    AND NOT (status = 'WAITING_USER' AND category = 'APPEAL')
    AND "statusChangedAt" <= $2
  ORDER BY "statusChangedAt" ASC, id ASC
  LIMIT $3::int
  FOR UPDATE SKIP LOCKED
)
UPDATE "SupportTicket" ticket
SET status = 'CLOSED',
    "closedAt" = COALESCE(ticket."closedAt", $1),
    "statusChangedAt" = $1,
    "updatedAt" = $1
FROM target
WHERE ticket.id = target.id
RETURNING ticket.id;
