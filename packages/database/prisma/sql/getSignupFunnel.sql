-- @param {DateTime} $1:from
-- @param {DateTime} $2:measuredAt
-- The members who joined in the period and still have their account, and how many of them went on to each
-- step. A withdrawal clears the verified time, so a withdrawn member would look unverified.
SELECT
  COUNT(*)::int AS "signedUpCount",
  COUNT(member."emailVerifiedAt")::int AS "emailVerifiedCount",
  COUNT(*) FILTER (
    WHERE EXISTS (
      SELECT 1
      FROM "AuthSecurityEvent" login
      WHERE login."targetUserId" = member."id"
        AND login."type" = 'LOGIN_SUCCESS'
        AND login."createdAt" <= $2
    )
  )::int AS "firstLoginCount"
FROM "UserAccount" member
WHERE member."kind" = 'MEMBER'
  AND member."deletedAt" IS NULL
  AND member."createdAt" >= $1
  AND member."createdAt" <= $2;
