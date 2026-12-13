-- Creation time of the oldest retention case that lockOrphanRetentionCases would take for disposal; no row when none.
SELECT retention_case."createdAt" AS "createdAt"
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
LIMIT 1;
