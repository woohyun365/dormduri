-- Deadline of the oldest report that disposeOldReportCases would delete: the end of its period, or its closing when that
-- came later. Null when none is due. $1 cutoff, $2 now, $3 open report statuses.
SELECT MIN(
    GREATEST(report."createdAt" + ($2::timestamptz - $1::timestamptz), report."closedAt")
  ) AS "dueAt"
FROM "ReportCase" report
WHERE report."createdAt" <= $1
  AND report.status::text <> ALL($3::text[])
  AND NOT EXISTS (
    SELECT 1
    FROM "RetentionCase" retention_case
    JOIN "RetainedIdentityHold" hold ON hold."retentionCaseId" = retention_case.id
    WHERE retention_case."sourceTable" = 'ReportCase'
      AND retention_case."sourceId" = report.id
      AND hold."releasedAt" IS NULL
      AND (hold."holdUntil" IS NULL OR hold."holdUntil" > $2::timestamptz)
  );
