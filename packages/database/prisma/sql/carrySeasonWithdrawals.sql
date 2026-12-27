-- Carries the season withdrawals of withdrawn accounts to the account the same person signed up with again, for seasons
-- that have not ended (docs/policies/season-participation.md, incident-enforcement.md IE-R10), with one WITHDRAWN event
-- each. The new row has no dormitory and no profile, and takes the gender of the new account. The statement runs at every
-- sign-up, with an empty list when there is nothing to carry, and writes both tables so that the number of statements
-- does not depend on what it finds. $1 withdrawn account ids, $2 new account id, $3 now.
WITH withdrawal AS (
  SELECT DISTINCT ON (participant."seasonId")
    participant."seasonId",
    participant."campusCodeSnapshot",
    COALESCE(participant."withdrawnAt", participant."declinedAt", $3::timestamptz) AS "withdrawnAt"
  FROM "SeasonParticipant" participant
  JOIN "Season" season ON season.id = participant."seasonId"
  WHERE participant."userId" = ANY($1::text[])
    AND (participant."participantStatus" = 'WITHDRAWN' OR participant."participationIntent" = 'DECLINED')
    AND season."seasonEndDate" >= ($3::timestamptz AT TIME ZONE 'Asia/Seoul')::date
  ORDER BY participant."seasonId", COALESCE(participant."withdrawnAt", participant."declinedAt") DESC NULLS LAST
), carried AS (
  INSERT INTO "SeasonParticipant"
    ("id", "seasonId", "userId", "participationIntent", "declinedAt", "participantStatus", "withdrawnAt",
     "campusCodeSnapshot", "genderSnapshot", "joinedAt", "createdAt", "updatedAt")
  SELECT gen_random_uuid()::text, withdrawal."seasonId", basics."userId", 'DECLINED', withdrawal."withdrawnAt",
    'WITHDRAWN', withdrawal."withdrawnAt", withdrawal."campusCodeSnapshot", basics.gender, $3::timestamptz,
    $3::timestamptz, $3::timestamptz
  FROM withdrawal
  JOIN "UserProfileBasics" basics ON basics."userId" = $2::text
  ON CONFLICT ("seasonId", "userId") DO NOTHING
  RETURNING "id", "seasonId", "userId"
)
INSERT INTO "SeasonParticipantLifecycleEvent"
  ("id", "participantId", "seasonId", "userId", "eventType", "actorType", "reason", "metadata", "occurredAt", "createdAt")
SELECT gen_random_uuid()::text, carried."id", carried."seasonId", carried."userId", 'WITHDRAWN', 'SYSTEM', 'CARRIED_OVER',
  jsonb_build_object('transitionOwner', 'account-rejoin', 'nextStatus', 'WITHDRAWN', 'nextIntent', 'DECLINED'),
  $3::timestamptz, $3::timestamptz
FROM carried
RETURNING "id";
