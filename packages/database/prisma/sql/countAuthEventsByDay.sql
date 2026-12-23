-- @param {DateTime} $1:from
-- @param {DateTime} $2:until
-- Daily counts of the four chart types by Korea date and account kind. A failed login, a lockout, a
-- code request and a mail failure often name no member, only the hash of the address: the logins and
-- sign-ups of the same hash name its members, and an account owns the hash from its creation until the
-- next account of that hash is created. findAuthEvents.sql decides the account by the same rules: change both
-- files together. The rows are grouped by date and enum first and turned into text after: sorting them all as text was
-- slower.
WITH owner AS (
  SELECT
    proof."emailHash",
    account."kind",
    account."createdAt" AS "ownedFrom",
    LEAD(account."createdAt") OVER (
      PARTITION BY proof."emailHash"
      ORDER BY account."createdAt", account."id"
    ) AS "ownedUntil"
  FROM (
    SELECT DISTINCT "emailHash", "targetUserId"
    FROM "AuthSecurityEvent"
    WHERE "type" IN ('LOGIN_SUCCESS', 'ACCOUNT_SIGNUP_SUCCEEDED')
      AND "emailHash" IS NOT NULL
      AND "targetUserId" IS NOT NULL
  ) proof
  JOIN "UserAccount" account ON account."id" = proof."targetUserId"
)
SELECT
  to_char(daily."day", 'YYYY-MM-DD') AS "date",
  daily."type"::text AS "type",
  CASE
    WHEN daily."kind" IS NULL THEN 'NONE'
    WHEN daily."kind" = 'MEMBER' THEN 'MEMBER'
    ELSE 'SYNTHETIC'
  END AS "account",
  SUM(daily."count")::int AS "count"
FROM (
  SELECT
    (event."createdAt" AT TIME ZONE 'Asia/Seoul')::date AS "day",
    event."type",
    COALESCE(target."kind", owner."kind") AS "kind",
    COUNT(*) AS "count"
  FROM "AuthSecurityEvent" event
  LEFT JOIN "UserAccount" target ON target."id" = event."targetUserId"
  LEFT JOIN owner
    ON event."targetUserId" IS NULL
    AND owner."emailHash" = event."emailHash"
    AND owner."ownedFrom" <= event."createdAt"
    AND (owner."ownedUntil" IS NULL OR event."createdAt" < owner."ownedUntil")
  WHERE event."type" IN (
      'LOGIN_FAILURE',
      'LOGIN_LOCKOUT',
      'VERIFICATION_CODE_REQUESTED',
      'MAIL_SEND_FAILURE'
    )
    AND event."createdAt" >= $1
    AND event."createdAt" < $2
  GROUP BY 1, 2, 3
) daily
GROUP BY 1, 2, 3
ORDER BY 1, 2, 3;
