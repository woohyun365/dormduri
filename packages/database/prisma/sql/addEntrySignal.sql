-- @param {String} $1:metric
-- @param {String} $3:entryPage
-- @param {String} $4:linkId? a promotion link the browser already knows
-- @param {String} $5:utmSource?
-- @param {String} $6:utmMedium?
-- @param {String} $7:utmCampaign? the three tags of a link the browser arrived with
-- @param {String} $8:channel counted when no registered link matches
-- $2 is the list of axes the metric is split by.
-- Counts one signal: finds the registered promotion link by its id or its three tags and adds one to every row of the
-- metric in a single statement (docs/policies/operational-observability.md OO-R6). The channel of a registered link wins.
-- Tags that match no link are not written anywhere. The rows are written in one order so that two signals at once wait
-- for each other instead of deadlocking.
WITH link AS (
  SELECT id, channel
  FROM "PromotionLink"
  WHERE id = $4::text
    OR ("utmSource" = $5::text AND "utmMedium" = $6::text AND "utmCampaign" = $7::text)
  LIMIT 1
), source AS (
  SELECT
    (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Seoul')::date AS day,
    COALESCE((SELECT channel FROM link), $8::text) AS channel,
    (SELECT id FROM link) AS "linkId"
), line AS (
  SELECT source.day, split.axis, split.value
  FROM source
  CROSS JOIN LATERAL (
    VALUES
      ('ALL', 'ALL'),
      ('CHANNEL', source.channel),
      ('ENTRY', $3::text),
      ('LINK', source."linkId")
  ) AS split(axis, value)
  WHERE split.value IS NOT NULL
    AND split.axis = ANY($2::text[])
), added AS (
  INSERT INTO "ProductMetricCount" AS total ("startsOn", metric, axis, value, count)
  SELECT day, $1::text, axis, value, 1
  FROM line
  ORDER BY axis, value
  ON CONFLICT ("startsOn", metric, axis, value) DO UPDATE
  SET count = total.count + 1
  RETURNING 1
)
SELECT to_char(day, 'YYYY-MM-DD') AS day, channel, "linkId"
FROM source
WHERE (SELECT COUNT(*) FROM added) > 0;
