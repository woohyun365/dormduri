-- Deadline of the oldest sanction that disposeOldSanctions would delete: the end of its period, or the time it stopped
-- being in force when that came later. A revoked one counts from its revocation. Null when none is due.
-- $1 cutoff, $2 now.
SELECT MIN(
    GREATEST(
      sanction."createdAt" + ($2::timestamptz - $1::timestamptz),
      COALESCE(
        sanction."revokedAt",
        sanction."endsAt",
        CASE
          WHEN sanction.kind IN ('SUSPENSION', 'PERMANENT_BAN')
            THEN account."deletedAt" + ($2::timestamptz - $1::timestamptz)
        END
      )
    )
  ) AS "dueAt"
FROM "Sanction" sanction
LEFT JOIN "UserAccount" account ON account.id = sanction."targetUserId"
WHERE sanction."createdAt" <= $1
  AND (
    sanction."revokedAt" IS NOT NULL
    OR (sanction."endsAt" IS NOT NULL AND sanction."endsAt" <= $2::timestamptz)
    OR (
      sanction."endsAt" IS NULL
      AND (
        sanction.kind NOT IN ('SUSPENSION', 'PERMANENT_BAN')
        OR NOT EXISTS (
          SELECT 1
          FROM "UserAccount" account
          WHERE account.id = sanction."targetUserId"
            AND (account."deletedAt" IS NULL OR account."deletedAt" > $1)
        )
      )
    )
  )
  AND NOT EXISTS (
    SELECT 1
    FROM "RegistrationBlock" block
    WHERE block."sanctionId" = sanction.id
      AND block."blockedUntil" > $2::timestamptz
  );
