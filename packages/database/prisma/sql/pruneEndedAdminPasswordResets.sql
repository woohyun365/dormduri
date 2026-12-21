-- Backoffice records cleanup (DR-R6): password reset codes used, expired or revoked before the cutoff.
WITH target AS (
  SELECT "id"
  FROM "AdminPasswordReset"
  WHERE "usedAt" < $1
     OR "expiresAt" < $1
     OR "revokedAt" < $1
  ORDER BY "expiresAt" ASC, "id" ASC
  LIMIT $2::int
), deleted AS (
  DELETE FROM "AdminPasswordReset" reset
  USING target
  WHERE reset."id" = target."id"
  RETURNING 1
)
SELECT COUNT(*)::int AS "deletedCount"
FROM deleted;
