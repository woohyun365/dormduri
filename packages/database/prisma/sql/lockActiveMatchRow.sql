-- Runs after the match's advisory lock is held, so the clock read here is later than every time the previous holder
-- wrote. CURRENT_TIMESTAMP would be the transaction's start, which can come before that holder's commit.
SELECT id, EXTRACT(EPOCH FROM clock_timestamp())::DOUBLE PRECISION AS "lockedAtEpochSeconds"
FROM "ActiveMatch"
WHERE id = $1
FOR UPDATE;
