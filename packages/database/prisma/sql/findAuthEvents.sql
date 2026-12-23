-- @param {DateTime} $1:from
-- @param {DateTime} $2:until
-- @param {String} $3:type?
-- @param {DateTime} $4:beforeTime?
-- @param {String} $5:beforeId?
-- @param {Int} $6:limit
-- One page of security events, newest first. An event that names no member belongs to the newest account
-- created by then whose login or sign-up has the same email hash. This and the names of the account kinds are the
-- rules of countAuthEventsByDay.sql: change both files together.
SELECT
  event."id",
  event."type"::text AS "type",
  event."severity"::text AS "severity",
  event."emailHash",
  event."createdAt",
  CASE
    WHEN COALESCE(target."kind", owner."kind") IS NULL THEN 'NONE'
    WHEN COALESCE(target."kind", owner."kind") = 'MEMBER' THEN 'MEMBER'
    ELSE 'SYNTHETIC'
  END AS "account"
FROM (
  SELECT "id", "type", "severity", "targetUserId", "emailHash", "createdAt"
  FROM "AuthSecurityEvent"
  WHERE "createdAt" >= $1
    AND "createdAt" < $2
    AND ($3::text IS NULL OR "type" = $3::"AuthSecurityEventType")
    AND ($4::timestamptz IS NULL OR ("createdAt", "id") < ($4::timestamptz, $5::text))
  ORDER BY "createdAt" DESC, "id" DESC
  LIMIT $6::int
) event
LEFT JOIN "UserAccount" target ON target."id" = event."targetUserId"
LEFT JOIN LATERAL (
  SELECT account."kind"
  FROM "AuthSecurityEvent" proof
  JOIN "UserAccount" account ON account."id" = proof."targetUserId"
  WHERE event."targetUserId" IS NULL
    AND proof."emailHash" = event."emailHash"
    AND proof."type" IN ('LOGIN_SUCCESS', 'ACCOUNT_SIGNUP_SUCCEEDED')
    AND account."createdAt" <= event."createdAt"
  ORDER BY account."createdAt" DESC, account."id" DESC
  LIMIT 1
) owner ON TRUE
ORDER BY event."createdAt" DESC, event."id" DESC;
