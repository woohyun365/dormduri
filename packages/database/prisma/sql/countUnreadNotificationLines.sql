-- How many lines of the member's inbox have an unread notification: the lines findNotificationLines.sql lists with $3.
-- $1 recipient, $2 the target types whose notifications share a line.
SELECT
  (
    COUNT(DISTINCT ("targetType", "targetId")) FILTER (WHERE "targetType"::text = ANY($2::text[]))
    + COUNT(*) FILTER (WHERE "targetType"::text <> ALL($2::text[]))
  )::int AS count
FROM "UserNotification"
WHERE "recipientUserId" = $1
  AND "readAt" IS NULL
  AND "hiddenAt" IS NULL;
