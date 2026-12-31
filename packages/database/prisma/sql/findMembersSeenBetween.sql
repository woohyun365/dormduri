-- Members who logged in, signed up or kept their login between two times, with their campus now. A check account, a
-- member who asked not to be counted and one who has withdrawn since are left out, whether or not the archive job already
-- took their events. The three event types all name the member as the target. $1 from, $2 until, $3 event types.
SELECT account.id AS "userId", basics.campus::text AS campus, account."createdAt" AS "signedUpAt"
FROM "UserAccount" account
LEFT JOIN "UserProfileBasics" basics ON basics."userId" = account.id
WHERE account.kind = 'MEMBER'
  AND account."uncountedAt" IS NULL
  AND account."deletedAt" IS NULL
  AND EXISTS (
    SELECT 1
    FROM "AuthSecurityEvent" event
    WHERE event."targetUserId" = account.id
      AND event."createdAt" >= $1::timestamptz
      AND event."createdAt" < $2::timestamptz
      AND event.type::text = ANY($3::text[])
  )
ORDER BY account.id;
