-- @param {String} $1:param1
-- @param {String} $2:param2
WITH _ AS (
    SELECT pg_notify($1, $2)
)
SELECT 1::int AS "notified" FROM _;
