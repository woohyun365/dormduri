-- Locks one retention case before a hold is written to it. The orphan case lock skips a locked case, and a case the
-- disposal already deleted comes back empty (the caller then opens a new case). NO KEY UPDATE, so the hold row of the same
-- transaction still passes its foreign key check.
SELECT id
FROM "RetentionCase"
WHERE id = $1
FOR NO KEY UPDATE;
