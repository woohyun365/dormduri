-- Locks a batch of retention cases that no hold and no report points at. The disposal statement that follows in the
-- same transaction checks them again under a new snapshot, so a hold committed after this statement began keeps its
-- case: a lock alone does not make this statement read the hold again. A case a hold writer has locked is skipped.
-- $1 limit.
SELECT retention_case.id
FROM "RetentionCase" retention_case
WHERE NOT EXISTS (
    SELECT 1 FROM "RetainedIdentityHold" hold WHERE hold."retentionCaseId" = retention_case.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM "RetainedVaultObjectHold" hold WHERE hold."retentionCaseId" = retention_case.id
  )
  AND NOT EXISTS (
    SELECT 1
    FROM "ReportCase" report
    WHERE retention_case."sourceTable" = 'ReportCase'
      AND report.id = retention_case."sourceId"
  )
ORDER BY retention_case."createdAt" ASC, retention_case.id ASC
LIMIT $1::int
FOR UPDATE SKIP LOCKED;
