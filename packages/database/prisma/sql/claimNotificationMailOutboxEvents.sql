-- @param {DateTime} $1:param1
-- @param {DateTime} $2:param2
WITH picked AS (
  SELECT "id"
  FROM "NotificationMailOutboxEvent"
  WHERE "availableAt" <= $1
    AND ("lockedAt" IS NULL OR "lockedAt" <= $2)
  ORDER BY "availableAt" ASC, "createdAt" ASC, "id" ASC
  LIMIT $4
  FOR UPDATE SKIP LOCKED
)
UPDATE "NotificationMailOutboxEvent" AS event
SET "lockedAt" = $1,
    "lockedBy" = $3,
    "sendAttempts" = event."sendAttempts" + 1
FROM picked
WHERE event."id" = picked."id"
RETURNING
  event."id",
  event."notificationId",
  event."createdAt",
  event."sendAttempts";
