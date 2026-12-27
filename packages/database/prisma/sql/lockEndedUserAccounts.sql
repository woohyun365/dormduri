-- Locks a batch of withdrawn accounts whose period has passed and that no kept record names. This is the only place
-- that says which records keep an account row (docs/policies/data-retention.md DR-R15): the disposal statement takes the
-- ids it returns, and the overdue age reads the oldest of them. Rows that go with the account by foreign key are not
-- listed, except the season participation and the tickets, which have an end of their own.
-- $1 cutoff, $2 limit.
SELECT account.id, account."deletedAt"
FROM "UserAccount" account
WHERE account."deletedAt" <= $1
  AND NOT EXISTS (
    SELECT 1 FROM "SeasonParticipant" participant WHERE participant."userId" = account.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM "SupportTicket" ticket WHERE ticket."requesterUserId" = account.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM "ReportCase" report WHERE report."reporterUserId" = account.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM "ReportCase" report WHERE report."targetUserId" = account.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM "Sanction" sanction WHERE sanction."targetUserId" = account.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM "ContentMeasure" measure WHERE measure."targetUserId" = account.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM "RegistrationBlock" block WHERE block."withdrawnUserId" = account.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM "AccountCarryover" carryover WHERE carryover."withdrawnUserId" = account.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM "SafetyRetentionRequest" request WHERE request."targetUserId" = account.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM "RetainedIdentity" anchor WHERE anchor."originalUserId" = account.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM "RetentionCase" retention_case WHERE retention_case."triggerUserId" = account.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM "RetainedVaultObject" vault_object WHERE vault_object."subjectUserId" = account.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM "ArchiveJob" job WHERE job."userId" = account.id AND job.status <> 'SUCCEEDED'
  )
ORDER BY account."deletedAt" ASC, account.id ASC
LIMIT $2::int
FOR UPDATE SKIP LOCKED;
