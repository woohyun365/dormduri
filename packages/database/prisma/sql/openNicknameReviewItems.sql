-- Opens one nickname review item for each member of a check (packages/moderation/data-access). One statement for all of
-- them, because the check writes every item and its audit row in one transaction with a time limit. "status" and
-- "dismissedTermIds" take their column defaults. $1 member ids, $2 when the check found them.
INSERT INTO "NicknameReviewItem" ("id", "userId", "detectedAt", "updatedAt")
SELECT gen_random_uuid()::text, member.id, $2::timestamptz, $2::timestamptz
FROM unnest($1::text[]) AS member(id)
RETURNING "id";
