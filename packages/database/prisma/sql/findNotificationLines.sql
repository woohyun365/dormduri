-- @param {String} $1:recipientUserId
-- @param $2:lineTargetTypes
-- @param {Boolean} $3:unreadOnly
-- @param {DateTime} $4:asOf?
-- @param {DateTime} $5:afterTime?
-- @param {String} $6:afterId?
-- @param {Int} $7:limit
-- The lines of a member's inbox, newest first. The notifications of one target of $2 are one line, every other one is a
-- line of its own, and a line stands where its newest notification does. Pages after the first count only what was there
-- as of $4, so a line that a new notification moves to the top meanwhile still comes in its old place. What the member took
-- out of the inbox ("hiddenAt") is in no line. It reads all the member's notifications, which a year's retention bounds.
WITH mine AS MATERIALIZED (
  SELECT
    id,
    kind,
    "targetType",
    CASE WHEN "targetType"::text = ANY($2::text[]) THEN "targetId" ELSE id END AS line,
    "readAt",
    "createdAt"
  FROM "UserNotification"
  WHERE "recipientUserId" = $1
    AND "hiddenAt" IS NULL
    AND ($4::timestamptz IS NULL OR "createdAt" <= $4)
), newest AS (
  SELECT DISTINCT ON ("targetType", line)
    id,
    kind,
    "targetType",
    line,
    "readAt",
    "createdAt",
    BOOL_OR("readAt" IS NULL) OVER own AS unread,
    MAX("readAt") OVER own AS "lastReadAt"
  FROM mine
  WINDOW own AS (PARTITION BY "targetType", line)
  ORDER BY "targetType", line, "createdAt" DESC, id DESC
), page AS (
  SELECT *
  FROM newest
  WHERE (NOT $3::boolean OR unread)
    AND ($5::timestamptz IS NULL OR ("createdAt", id) < ($5, $6::text))
  ORDER BY "createdAt" DESC, id DESC
  LIMIT $7::int
)
SELECT
  page.id,
  page."createdAt",
  CASE WHEN page.unread THEN NULL ELSE page."lastReadAt" END AS "readAt",
  -- An unread line counts what is unread, also where only its newest notification was read before the lines were.
  (
    SELECT GREATEST(COUNT(*), 1)::int
    FROM mine
    WHERE mine."targetType" = page."targetType"
      AND mine.line = page.line
      AND mine.kind = page.kind
      AND mine."readAt" IS NOT DISTINCT FROM CASE WHEN page.unread THEN NULL ELSE page."readAt" END
  ) AS count
FROM page
ORDER BY page."createdAt" DESC, page.id DESC;
