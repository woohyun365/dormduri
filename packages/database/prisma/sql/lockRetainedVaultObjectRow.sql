-- Locks one vault object while a hold is placed and disposeAfter is rewritten. The disposal statement skips a
-- locked row, and a row the disposal already took comes back empty. NO KEY UPDATE, so the hold row of the same
-- transaction still passes its foreign key check.
SELECT id
FROM "RetainedVaultObject"
WHERE id = $1
FOR NO KEY UPDATE;
