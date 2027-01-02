-- Carries the blocks other members hold against withdrawn accounts to the account the same person signed up with again
-- (docs/policies/incident-enforcement.md IE-R10). A carried row points at the block it carries and goes with it. The
-- statement runs at every sign-up, with an empty list when there is nothing to carry. It locks the blocks it carries: a
-- block being lifted is waited for and then left out, and one lifted later waits for this sign-up and takes the copy too.
-- $1 withdrawn account ids, $2 new account id, $3 now.
INSERT INTO "UserBlock" AS carried
  ("id", "blockerUserId", "blockedUserId", "blockedAt", "carriedFromBlockId", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, block."blockerUserId", $2::text, block."blockedAt", block.id, $3::timestamptz, $3::timestamptz
FROM "UserBlock" block
JOIN "UserAccount" blocker ON blocker.id = block."blockerUserId"
WHERE block."blockedUserId" = ANY($1::text[])
  AND block."carriedFromBlockId" IS NULL
  AND block."unblockedAt" IS NULL
  AND blocker."deletedAt" IS NULL
FOR SHARE OF block
RETURNING carried."id";
