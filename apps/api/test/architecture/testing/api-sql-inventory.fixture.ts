export const forbiddenRawSqlPattern = /\.\$(?:queryRaw|executeRaw)(?:Unsafe)?\s*(?:<|\(|`)/;
export const unsafeTypedSqlPayloadPattern = /\.\$queryRawTyped\s*(?:<[^>]*>)?\s*\(\s*(?:`|'|")/;
export const forbiddenSessionAdvisoryLockPattern =
  /\bpg_(?:try_)?advisory_lock\s*\(|\bpg_advisory_unlock/i;
export const transactionAdvisoryLockPattern = /\bpg_advisory_xact_lock\s*\(/i;
export const skipLockedPattern = /\bFOR\s+UPDATE\s+SKIP\s+LOCKED\b/i;
export const sqlTimePattern = /\bCURRENT_TIMESTAMP\b|\bNOW\s*\(|\bclock_timestamp\s*\(/i;

export const allowedSqlAssetCategories = [
  'cleanup-delete',
  'db-time',
  'row-lock',
  'transaction-lock',
  'typedsql-query',
  'worker-claim',
] as const;

type SqlAssetCategory = (typeof allowedSqlAssetCategories)[number];

interface SqlAssetInventoryEntry {
  path: string;
  owner: string;
  category: SqlAssetCategory;
  requiredPatterns: readonly RegExp[];
  rationale: string;
}

export const sqlAssetInventory: readonly SqlAssetInventoryEntry[] = [
  sqlEntry({
    path: 'prisma/sql/acquireTransactionAdvisoryLock.sql',
    owner: 'platform/database',
    category: 'transaction-lock',
    requiredPatterns: [transactionAdvisoryLockPattern, /hashtext\(\$1\)/i, /hashtext\(\$2\)/i],
    rationale: 'shared advisory lock helper is transaction-scoped and never session-scoped.',
  }),
  sqlEntry({
    path: 'prisma/sql/addEntrySignal.sql',
    owner: 'engagement/product-metrics/signals',
    category: 'db-time',
    requiredPatterns: [
      /FROM\s+"PromotionLink"/i,
      /\(CURRENT_TIMESTAMP\s+AT\s+TIME\s+ZONE\s+'Asia\/Seoul'\)::date/i,
      /ORDER\s+BY\s+axis,\s*value/i,
      /ON\s+CONFLICT\s+\("startsOn",\s*metric,\s*axis,\s*value\)\s+DO\s+UPDATE\s+SET\s+count\s+=\s+total\.count\s+\+\s+1/i,
    ],
    rationale:
      'one entry signal adds one to every row of its metric on the Korean day of the DB clock in one statement, in one row order so that two signals at once wait instead of deadlocking; tags that match no registered link are written nowhere.',
  }),
  sqlEntry({
    path: 'prisma/sql/anonymizeDeactivatedAdminAccounts.sql',
    owner: 'backoffice-api/audit-retention',
    category: 'typedsql-query',
    requiredPatterns: [
      /UPDATE\s+"AdminAccount"\s+account/i,
      /account\."status"\s+=\s+'DEACTIVATED'\s+AND\s+account\."anonymizedAt"\s+IS\s+NULL\s+AND\s+NOT\s+EXISTS/i,
      /event\."actorAccountId"\s+=\s+account\."id"/i,
      /event\."targetType"\s+=\s+'ADMIN_ACCOUNT'\s+AND\s+event\."targetId"\s+=\s+account\."id"/i,
      /LIMIT\s+\$2::int/i,
      /WHERE\s+account\."id"\s+=\s+target\."id"\s+AND\s+account\."status"\s+=\s+'DEACTIVATED'\s+AND\s+account\."anonymizedAt"\s+IS\s+NULL/i,
    ],
    rationale:
      'backoffice cleanup step 4 anonymizes a deactivated account once no audit row names it, repeating the conditions on the UPDATE so a rerun or an overlapping run changes nothing.',
  }),
  sqlEntry({
    path: 'prisma/sql/claimAuthMailOutboxEvents.sql',
    owner: 'user/auth/mail',
    category: 'worker-claim',
    requiredPatterns: [
      /FROM\s+"AuthMailOutboxEvent"/i,
      /ORDER\s+BY\s+\("mailKind"\s+=\s+'LEGAL_REVISION_NOTICE'\)\s+ASC,\s*"availableAt"\s+ASC,\s*"createdAt"\s+ASC,\s*"id"\s+ASC/i,
      /LIMIT\s+\$4/i,
      skipLockedPattern,
      /"lockedAt"\s+=\s+\$1/i,
      /"lockedBy"\s+=\s+\$3/i,
      /"updatedAt"\s+=\s+\$1/i,
    ],
    rationale: 'auth mail dispatcher uses a bounded SKIP LOCKED lease claim.',
  }),
  sqlEntry({
    path: 'prisma/sql/claimChatRealtimeOutboxEvents.sql',
    owner: 'matching/chat/outbox',
    category: 'worker-claim',
    requiredPatterns: [
      /FROM\s+"ChatRealtimeOutboxEvent"/i,
      /ORDER\s+BY\s+"availableAt"\s+ASC,\s*"occurredAt"\s+ASC,\s*"id"\s+ASC/i,
      /LIMIT\s+\$3/i,
      skipLockedPattern,
      /SET\s+"availableAt"\s+=\s+\$2/i,
      /"publishAttempts"\s+=\s+event\."publishAttempts"\s+\+\s+1/i,
    ],
    rationale:
      'chat realtime dispatcher claims bounded publishable events without double-claiming rows.',
  }),
  sqlEntry({
    path: 'prisma/sql/claimNotificationMailOutboxEvents.sql',
    owner: 'engagement/notifications/mail',
    category: 'worker-claim',
    requiredPatterns: [
      /FROM\s+"NotificationMailOutboxEvent"/i,
      /ORDER\s+BY\s+"availableAt"\s+ASC,\s*"createdAt"\s+ASC,\s*"id"\s+ASC/i,
      /LIMIT\s+\$4/i,
      skipLockedPattern,
      /"lockedAt"\s+=\s+\$1/i,
      /"lockedBy"\s+=\s+\$3/i,
    ],
    rationale: 'notification mail dispatcher uses a bounded SKIP LOCKED lease claim.',
  }),
  sqlEntry({
    path: 'prisma/sql/claimNotificationOutboxEvents.sql',
    owner: 'engagement/notifications/outbox',
    category: 'worker-claim',
    requiredPatterns: [
      /FROM\s+"NotificationOutboxEvent"/i,
      /ORDER\s+BY\s+"availableAt"\s+ASC,\s*"createdAt"\s+ASC,\s*"id"\s+ASC/i,
      /LIMIT\s+\$4/i,
      skipLockedPattern,
      /"lockedAt"\s+=\s+\$1/i,
      /"lockedBy"\s+=\s+\$3/i,
    ],
    rationale: 'notification dispatcher uses a bounded SKIP LOCKED lease claim.',
  }),
  sqlEntry({
    path: 'prisma/sql/claimRetentionArchiveJobs.sql',
    owner: 'compliance/retention/archive-jobs',
    category: 'worker-claim',
    requiredPatterns: [
      /FROM\s+"ArchiveJob"/i,
      /ORDER\s+BY\s+"nextRunAt"\s+ASC,\s*"createdAt"\s+ASC,\s*"id"\s+ASC/i,
      /LIMIT\s+\$3/i,
      skipLockedPattern,
      /"nextRunAt"\s+=\s+\$2/i,
      /"lastAttemptAt"\s+=\s+\$1/i,
    ],
    rationale: 'retention archive jobs are claimed in bounded deterministic batches.',
  }),
  sqlEntry({
    path: 'prisma/sql/consumeAuthRealtimeTicket.sql',
    owner: 'user/auth/realtime-tickets',
    category: 'db-time',
    requiredPatterns: [
      /DELETE\s+FROM\s+"AuthRealtimeTicket"/i,
      /"ticketHash"\s+=\s+\$1/i,
      /"expiresAt"\s+>\s+CURRENT_TIMESTAMP/i,
      /RETURNING\s+"sessionId",\s*"userId"/i,
    ],
    rationale:
      'realtime ticket consumption deletes the row once before its expiry on DB time, so two instances cannot both admit it.',
  }),
  sqlEntry({
    path: 'prisma/sql/closeIdleSupportTickets.sql',
    owner: 'engagement/support/repositories',
    category: 'worker-claim',
    requiredPatterns: [
      /status\s+IN\s+\('WAITING_USER',\s*'RESOLVED'\)/i,
      /"statusChangedAt"\s+<=\s+\$2/i,
      /ORDER\s+BY\s+"statusChangedAt"\s+ASC,\s*id\s+ASC/i,
      /LIMIT\s+\$3::int/i,
      skipLockedPattern,
      /"closedAt"\s+=\s+COALESCE\(ticket\."closedAt",\s*\$1\)/i,
      /"statusChangedAt"\s+=\s+\$1/i,
    ],
    rationale:
      'the lifecycle sweep closes a bounded batch of tickets that waited 14 days for the member, leaving a ticket another write holds to the next run; a resolved ticket keeps the time its retention period counts from.',
  }),
  sqlEntry({
    path: 'prisma/sql/disposeClosedSupportTickets.sql',
    owner: 'engagement/support/retention',
    category: 'cleanup-delete',
    requiredPatterns: [
      /status\s+=\s+'CLOSED'/i,
      /"closedAt"\s+<=\s+\$1/i,
      /\(category\s+IN\s+\('REPORT_OR_BLOCK',\s*'APPEAL'\)\)\s+=\s+\$5::boolean/i,
      /ORDER\s+BY\s+"closedAt"\s+ASC,\s*id\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"SupportTicket"\s+ticket\s+USING\s+target/i,
      /ON\s+CONFLICT\s+\(task,\s*"disposalDate"\)\s+DO\s+UPDATE/i,
    ],
    rationale:
      'support ticket disposal deletes bounded closed tickets of one retention group with their messages and records the count in the same statement; a closed ticket changes no more, so it takes no row lock (the worker has no UPDATE grant there).',
  }),
  sqlEntry({
    path: 'prisma/sql/disposeDueRetainedIdentities.sql',
    owner: 'compliance/retention/application',
    category: 'worker-claim',
    requiredPatterns: [
      /FROM\s+"RetainedIdentity"/i,
      /"disposeAfter"\s+<=\s+\$1/i,
      /ORDER\s+BY\s+"disposeAfter"\s+ASC,\s*id\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      skipLockedPattern,
      /DELETE\s+FROM\s+"ArchiveJob"\s+job\s+USING\s+target/i,
      /job\.status\s+=\s+'SUCCEEDED'/i,
      /DELETE\s+FROM\s+"RetainedIdentity"\s+identity\s+USING\s+target/i,
      /INSERT\s+INTO\s+"DataDisposalRecord"/i,
      /ON\s+CONFLICT\s+\(task,\s*"disposalDate"\)\s+DO\s+UPDATE/i,
    ],
    rationale:
      'identity anchor disposal takes bounded unlocked rows whose holds ended, deletes them with their succeeded archive jobs and records the count in the same statement.',
  }),
  sqlEntry({
    path: 'prisma/sql/disposeDetachedRetainedIdentityArchiveJobs.sql',
    owner: 'compliance/retention/application',
    category: 'worker-claim',
    requiredPatterns: [
      /FROM\s+"ArchiveJob"/i,
      /"retainedIdentityId"\s+IS\s+NULL/i,
      /status\s+=\s+'SUCCEEDED'/i,
      /ORDER\s+BY\s+"lastSucceededAt"\s+ASC,\s*id\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      skipLockedPattern,
      /DELETE\s+FROM\s+"ArchiveJob"\s+job\s+USING\s+target/i,
      /INSERT\s+INTO\s+"DataDisposalRecord"/i,
      /ON\s+CONFLICT\s+\(task,\s*"disposalDate"\)\s+DO\s+UPDATE/i,
    ],
    rationale:
      'archive jobs that succeeded after their identity anchor went are taken in bounded unlocked batches, deleted and counted in the same statement.',
  }),
  sqlEntry({
    path: 'prisma/sql/carryUserBlocks.sql',
    owner: 'safety/blocks',
    category: 'typedsql-query',
    requiredPatterns: [
      /INSERT\s+INTO\s+"UserBlock"\s+AS\s+carried/i,
      /block\."blockedUserId"\s+=\s+ANY\(\$1::text\[\]\)/i,
      /block\."carriedFromBlockId"\s+IS\s+NULL/i,
      /block\."unblockedAt"\s+IS\s+NULL/i,
      /blocker\."deletedAt"\s+IS\s+NULL/i,
      /FOR\s+SHARE\s+OF\s+block/i,
    ],
    rationale:
      'a sign-up copies the blocks other members still hold in one statement that also runs with nothing to copy; the generated client has no INSERT … SELECT.',
  }),
  sqlEntry({
    path: 'prisma/sql/carrySeasonWithdrawals.sql',
    owner: 'matching/season-participants/account-rejoin',
    category: 'typedsql-query',
    requiredPatterns: [
      /participant\."userId"\s+=\s+ANY\(\$1::text\[\]\)/i,
      /season\."seasonEndDate"\s+>=\s+\(\$3::timestamptz\s+AT\s+TIME\s+ZONE\s+'Asia\/Seoul'\)::date/i,
      /ON\s+CONFLICT\s+\("seasonId",\s*"userId"\)\s+DO\s+NOTHING/i,
      /INSERT\s+INTO\s+"SeasonParticipantLifecycleEvent"/i,
    ],
    rationale:
      'a sign-up carries the withdrawals of running seasons and their events in one statement that also runs with nothing to carry, so the number of statements stays the same.',
  }),
  sqlEntry({
    path: 'prisma/sql/disposeDueRetainedVaultObjects.sql',
    owner: 'compliance/retention/application',
    category: 'worker-claim',
    requiredPatterns: [
      /FROM\s+"RetainedVaultObject"/i,
      /"disposeAfter"\s+<=\s+\$1/i,
      /ORDER\s+BY\s+"disposeAfter"\s+ASC,\s*id\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      skipLockedPattern,
      /DELETE\s+FROM\s+"RetainedVaultObject"\s+object\s+USING\s+target/i,
      /INSERT\s+INTO\s+"DataDisposalRecord"/i,
      /ON\s+CONFLICT\s+\(task,\s*"disposalDate"\)\s+DO\s+UPDATE/i,
    ],
    rationale:
      'vault object disposal takes bounded unlocked rows whose holds ended, deletes them and records the count in the same statement.',
  }),
  sqlEntry({
    path: 'prisma/sql/disposeDueRetentionAccessLogs.sql',
    owner: 'compliance/retention/application',
    category: 'cleanup-delete',
    requiredPatterns: [
      /FROM\s+"RetentionAccessLog"/i,
      /"logRetentionHoldUntil"\s+<=\s+\$1/i,
      /ORDER\s+BY\s+"logRetentionHoldUntil"\s+ASC,\s*id\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"RetentionAccessLog"\s+log\s+USING\s+target/i,
      /INSERT\s+INTO\s+"DataDisposalRecord"/i,
      /ON\s+CONFLICT\s+\(task,\s*"disposalDate"\)\s+DO\s+UPDATE/i,
    ],
    rationale:
      'retention access-log disposal deletes bounded rows three years after access and records the count in the same statement; a log row is never updated, so it takes no row lock (the worker has no UPDATE grant there).',
  }),
  sqlEntry({
    path: 'prisma/sql/disposeEndedRegistrationBlocks.sql',
    owner: 'compliance/retention/application',
    category: 'cleanup-delete',
    requiredPatterns: [
      /FROM\s+"RegistrationBlock"/i,
      /"blockedUntil"\s+<=\s+\$1/i,
      /ORDER\s+BY\s+"blockedUntil"\s+ASC,\s*id\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"RegistrationBlock"\s+block\s+USING\s+target/i,
      /INSERT\s+INTO\s+"DataDisposalRecord"/i,
      /ON\s+CONFLICT\s+\(task,\s*"disposalDate"\)\s+DO\s+UPDATE/i,
    ],
    rationale:
      'registration-block disposal deletes bounded blocks once they end, with the email hash they kept, and records the count in the same statement; only an earlier step of the same sweep changes a block, so it takes no row lock.',
  }),
  sqlEntry({
    path: 'prisma/sql/disposeEndedAccountCarryovers.sql',
    owner: 'compliance/retention/account-carryovers',
    category: 'cleanup-delete',
    requiredPatterns: [
      /FROM\s+"AccountCarryover"\s+carryover/i,
      /carryover\."keepUntil"\s+<=\s+\$1/i,
      /OR\s+NOT\s+\(\s*EXISTS\s+\(\s*SELECT\s+1\s+FROM\s+"Sanction"/i,
      /ORDER\s+BY\s+carryover\."keepUntil"\s+ASC,\s*carryover\.id\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"AccountCarryover"\s+carryover\s+USING\s+target/i,
      /INSERT\s+INTO\s+"DataDisposalRecord"/i,
      /ON\s+CONFLICT\s+\(task,\s*"disposalDate"\)\s+DO\s+UPDATE/i,
    ],
    rationale:
      'the links of withdrawn accounts go, with the email hash they kept, at their end or once nothing is left to carry, and the count is recorded in the same statement; only the sweep deletes them, so it takes no row lock.',
  }),
  sqlEntry({
    path: 'prisma/sql/disposeEndedMemberFeedback.sql',
    owner: 'engagement/member-feedback/retention',
    category: 'cleanup-delete',
    requiredPatterns: [
      /FROM\s+"MemberFeedbackPeriod"/i,
      /"endsOn"\s+<\s+\(\$1::timestamptz\s+AT\s+TIME\s+ZONE\s+'Asia\/Seoul'\)::date/i,
      /ORDER\s+BY\s+"endsOn"\s+ASC,\s*id\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"MemberFeedbackPeriod"\s+period\s+USING\s+target/i,
      /INSERT\s+INTO\s+"DataDisposalRecord"/i,
      /ON\s+CONFLICT\s+\(task,\s*"disposalDate"\)\s+DO\s+UPDATE/i,
    ],
    rationale:
      'feedback periods go with their counts three years after their last day and the count is recorded in the same statement; an ended period is never written again, so it takes no row lock (the worker has no UPDATE grant there).',
  }),
  sqlEntry({
    path: 'prisma/sql/disposeEndedMemberFeedbackNotes.sql',
    owner: 'engagement/member-feedback/retention',
    category: 'cleanup-delete',
    requiredPatterns: [
      /JOIN\s+"MemberFeedbackNote"\s+note\s+ON\s+note\."periodId"\s+=\s+period\.id/i,
      /period\."endsOn"\s+<\s+\(\$1::timestamptz\s+AT\s+TIME\s+ZONE\s+'Asia\/Seoul'\)::date/i,
      /ORDER\s+BY\s+period\."endsOn"\s+ASC,\s*note\.id\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"MemberFeedbackNote"\s+note\s+USING\s+target/i,
      /INSERT\s+INTO\s+"DataDisposalRecord"/i,
      /ON\s+CONFLICT\s+\(task,\s*"disposalDate"\)\s+DO\s+UPDATE/i,
    ],
    rationale:
      'notes go one year after the last day of their period, which stays with its counts, and the count is recorded in the same statement; a note is never updated, so it takes no row lock (the worker has no UPDATE grant there).',
  }),
  sqlEntry({
    path: 'prisma/sql/disposeEndedSignupAttributions.sql',
    owner: 'engagement/product-metrics/retention',
    category: 'cleanup-delete',
    requiredPatterns: [
      /attribution\."createdAt"\s+<\s+\$1::timestamptz\s+OR\s+account\."deletedAt"\s+IS\s+NOT\s+NULL/i,
      /ORDER\s+BY\s+attribution\."createdAt"\s+ASC,\s*attribution\."userId"\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"SignupAttribution"\s+attribution\s+USING\s+target/i,
      /INSERT\s+INTO\s+"DataDisposalRecord"/i,
      /ON\s+CONFLICT\s+\(task,\s*"disposalDate"\)\s+DO\s+UPDATE/i,
    ],
    rationale:
      'signup sources go one year after the signup, or at once when the member has withdrawn, and the count is recorded in the same statement; a source is never updated, so it takes no row lock (the worker has no UPDATE grant there).',
  }),
  sqlEntry({
    path: 'prisma/sql/disposeOldContentMeasures.sql',
    owner: 'safety/retention',
    category: 'cleanup-delete',
    requiredPatterns: [
      /FROM\s+"ContentMeasure"/i,
      /"createdAt"\s+<=\s+\$1/i,
      /ORDER\s+BY\s+"createdAt"\s+ASC,\s*id\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"ContentMeasure"\s+measure\s+USING\s+target/i,
      /INSERT\s+INTO\s+"DataDisposalRecord"/i,
      /ON\s+CONFLICT\s+\(task,\s*"disposalDate"\)\s+DO\s+UPDATE/i,
    ],
    rationale:
      'content measure disposal deletes bounded rows three years after they were made and records the count in the same statement; it takes no row lock (the worker has no UPDATE grant there).',
  }),
  sqlEntry({
    path: 'prisma/sql/disposeOldProductMetrics.sql',
    owner: 'engagement/product-metrics/retention',
    category: 'cleanup-delete',
    requiredPatterns: [
      /"startsOn"\s+<=\s+\(\$1::timestamptz\s+AT\s+TIME\s+ZONE\s+'Asia\/Seoul'\)::date/i,
      /ORDER\s+BY\s+"startsOn"\s+ASC\s+LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"ProductMetricCount"\s+total\s+USING\s+target/i,
      /DELETE\s+FROM\s+"ProductMetricCohort"\s+cohort\s+USING\s+target/i,
      /DELETE\s+FROM\s+"ProductMetricPeriod"\s+period\s+USING\s+target/i,
      /INSERT\s+INTO\s+"DataDisposalRecord"/i,
      /ON\s+CONFLICT\s+\(task,\s*"disposalDate"\)\s+DO\s+UPDATE/i,
    ],
    rationale:
      'product metric totals go three years after the first day they count, the three tables sharing one limit, and the count is recorded in the same statement; old totals are never updated, so it takes no row lock (the worker has no UPDATE grant there).',
  }),
  sqlEntry({
    path: 'prisma/sql/disposeOldReportCases.sql',
    owner: 'safety/retention',
    category: 'cleanup-delete',
    requiredPatterns: [
      /FROM\s+"ReportCase"\s+report/i,
      /report\."createdAt"\s+<=\s+\$1/i,
      /report\.status::text\s+<>\s+ALL\(\$5::text\[\]\)/i,
      /ORDER\s+BY\s+report\."createdAt"\s+ASC,\s*report\.id\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"RetentionCase"\s+retention_case\s+USING\s+target/i,
      /DELETE\s+FROM\s+"ReportCase"\s+report\s+USING\s+target/i,
      /INSERT\s+INTO\s+"DataDisposalRecord"/i,
      /ON\s+CONFLICT\s+\(task,\s*"disposalDate"\)\s+DO\s+UPDATE/i,
    ],
    rationale:
      'report disposal deletes bounded closed reports three years after they came in, with their events and their hold-free retention case, and records the count in the same statement; a closed report never opens again, so it takes no row lock (the worker has no UPDATE grant there).',
  }),
  sqlEntry({
    path: 'prisma/sql/disposeOldSanctions.sql',
    owner: 'safety/retention',
    category: 'cleanup-delete',
    requiredPatterns: [
      /FROM\s+"Sanction"\s+sanction/i,
      /sanction\."createdAt"\s+<=\s+\$1/i,
      /sanction\.kind\s+NOT\s+IN\s+\('SUSPENSION',\s*'PERMANENT_BAN'\)/i,
      /NOT\s+EXISTS\s+\(\s*SELECT\s+1\s+FROM\s+"RegistrationBlock"\s+block/i,
      /ORDER\s+BY\s+sanction\."createdAt"\s+ASC,\s*sanction\.id\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"Sanction"\s+sanction\s+USING\s+target/i,
      /INSERT\s+INTO\s+"DataDisposalRecord"/i,
      /ON\s+CONFLICT\s+\(task,\s*"disposalDate"\)\s+DO\s+UPDATE/i,
    ],
    rationale:
      'sanction disposal deletes bounded ended sanctions three years after they were made, keeps those a running registration block names and records the count in the same statement; it takes no row lock (the worker has no UPDATE grant there).',
  }),
  sqlEntry({
    path: 'prisma/sql/disposeEndedUserAccounts.sql',
    owner: 'user/account-lifecycle/retention',
    category: 'cleanup-delete',
    requiredPatterns: [
      /DELETE\s+FROM\s+"AuthMailOutboxEvent"\s+mail\s+WHERE\s+mail\."targetUserId"\s+=\s+ANY\(\$1::text\[\]\)/i,
      /DELETE\s+FROM\s+"UserAccount"\s+account\s+WHERE\s+account\.id\s+=\s+ANY\(\$1::text\[\]\)\s+AND\s+account\."deletedAt"\s+IS\s+NOT\s+NULL/i,
      /INSERT\s+INTO\s+"DataDisposalRecord"/i,
      /ON\s+CONFLICT\s+\(task,\s*"disposalDate"\)\s+DO\s+UPDATE/i,
    ],
    rationale:
      'the withdrawn accounts locked by lockEndedUserAccounts are deleted with their notice mails, which name them without a foreign key, and counted in the same statement.',
  }),
  sqlEntry({
    path: 'prisma/sql/disposeEndedUserBlocks.sql',
    owner: 'safety/blocks',
    category: 'cleanup-delete',
    requiredPatterns: [
      /"unblockedAt"\s+<=\s+\$1/i,
      /blocker\."deletedAt"\s+<=\s+\$1/i,
      /blocked\."deletedAt"\s+<=\s+\$1/i,
      /ORDER\s+BY\s+MIN\(basis\)\s+ASC,\s*id\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"UserBlock"\s+block\s+USING\s+target/i,
      /INSERT\s+INTO\s+"DataDisposalRecord"/i,
      /ON\s+CONFLICT\s+\(task,\s*"disposalDate"\)\s+DO\s+UPDATE/i,
    ],
    rationale:
      'block disposal deletes bounded blocks three years after the earliest of their three ends and records the count in the same statement; an end time is never cleared, so it takes no row lock (the worker has no UPDATE grant there).',
  }),
  sqlEntry({
    path: 'prisma/sql/disposeExpiredUserNotifications.sql',
    owner: 'engagement/notifications/retention',
    category: 'cleanup-delete',
    requiredPatterns: [
      /"createdAt"\s+<=\s+\$1/i,
      /ORDER\s+BY\s+"createdAt"\s+ASC,\s*id\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"UserNotification"\s+notification\s+USING\s+target/i,
      /AND\s+\(notification\."readAt"\s+IS\s+NULL\s+OR\s+notification\."readAt"\s+<=\s+\$1\)/i,
      /INSERT\s+INTO\s+"DataDisposalRecord"/i,
      /ON\s+CONFLICT\s+\(task,\s*"disposalDate"\)\s+DO\s+UPDATE/i,
    ],
    rationale:
      'notification disposal deletes bounded rows a year after they were read or made and records the count in the same statement; it takes no row lock (the worker has no UPDATE grant there), so the delete checks the read time again.',
  }),
  sqlEntry({
    path: 'prisma/sql/disposeOldDataDisposalRecords.sql',
    owner: 'compliance/retention/application',
    category: 'worker-claim',
    requiredPatterns: [
      /FROM\s+"DataDisposalRecord"/i,
      /"disposalDate"\s+<\s+\(\$1::timestamptz\s+AT\s+TIME\s+ZONE\s+'Asia\/Seoul'\)::date/i,
      /ORDER\s+BY\s+"disposalDate"\s+ASC,\s*task\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      skipLockedPattern,
      /DELETE\s+FROM\s+"DataDisposalRecord"\s+old_record\s+USING\s+target/i,
      /INSERT\s+INTO\s+"DataDisposalRecord"/i,
      /ON\s+CONFLICT\s+\(task,\s*"disposalDate"\)\s+DO\s+UPDATE/i,
    ],
    rationale:
      "disposal records older than three KST years are deleted in bounded batches and the count joins today's record of this task.",
  }),
  sqlEntry({
    path: 'prisma/sql/disposeOrphanRetentionCases.sql',
    owner: 'compliance/retention/application',
    category: 'cleanup-delete',
    requiredPatterns: [
      /FROM\s+"RetentionCase"\s+retention_case/i,
      /retention_case\.id\s+=\s+ANY\(\$1::text\[\]\)/i,
      /NOT\s+EXISTS\s+\(\s*SELECT\s+1\s+FROM\s+"RetainedIdentityHold"/i,
      /NOT\s+EXISTS\s+\(\s*SELECT\s+1\s+FROM\s+"RetainedVaultObjectHold"/i,
      /retention_case\."sourceTable"\s+=\s+'ReportCase'/i,
      /DELETE\s+FROM\s+"RetentionCase"\s+retention_case\s+USING\s+target/i,
      /INSERT\s+INTO\s+"DataDisposalRecord"/i,
      /ON\s+CONFLICT\s+\(task,\s*"disposalDate"\)\s+DO\s+UPDATE/i,
    ],
    rationale:
      "the cases locked by lockOrphanRetentionCases are checked again under this statement's snapshot, deleted when no hold and no existing report points at them, and the count joins today's record of this task.",
  }),
  sqlEntry({
    path: 'prisma/sql/findChatRealtimeOutboxRecipients.sql',
    owner: 'matching/chat/outbox',
    category: 'typedsql-query',
    requiredPatterns: [
      /FROM\s+"ChatRealtimeEventRecipient"/i,
      /WHERE\s+"eventId"\s+=\s+\$1/i,
      /ORDER\s+BY\s+"userId"\s+ASC/i,
    ],
    rationale: 'chat realtime recipient lookup stays in generated TypedSQL.',
  }),
  sqlEntry({
    path: 'prisma/sql/findMembersSeenBetween.sql',
    owner: 'user/members/activity',
    category: 'typedsql-query',
    requiredPatterns: [
      /account\.kind\s+=\s+'MEMBER'\s+AND\s+account\."uncountedAt"\s+IS\s+NULL\s+AND\s+account\."deletedAt"\s+IS\s+NULL/i,
      /event\."targetUserId"\s+=\s+account\.id/i,
      /event\."createdAt"\s+>=\s+\$1::timestamptz\s+AND\s+event\."createdAt"\s+<\s+\$2::timestamptz/i,
      /event\.type::text\s+=\s+ANY\(\$3::text\[\]\)/i,
    ],
    rationale:
      'members with a login record between two times are read once each with their campus; check accounts, members who asked not to be counted and withdrawn members are left out.',
  }),
  sqlEntry({
    path: 'prisma/sql/findOldestDueReportCase.sql',
    owner: 'safety/retention',
    category: 'typedsql-query',
    requiredPatterns: [
      /FROM\s+"ReportCase"\s+report/i,
      /report\."createdAt"\s+<=\s+\$1/i,
      /report\.status::text\s+<>\s+ALL\(\$3::text\[\]\)/i,
      /GREATEST\(/i,
    ],
    rationale:
      'the report task reads the oldest deadline its disposal statement would delete by, with the same conditions, for the overdue gauge.',
  }),
  sqlEntry({
    path: 'prisma/sql/findOldestDueSanction.sql',
    owner: 'safety/retention',
    category: 'typedsql-query',
    requiredPatterns: [
      /FROM\s+"Sanction"\s+sanction/i,
      /sanction\."createdAt"\s+<=\s+\$1/i,
      /NOT\s+EXISTS\s+\(\s*SELECT\s+1\s+FROM\s+"RegistrationBlock"\s+block/i,
      /GREATEST\(/i,
    ],
    rationale:
      'the sanction task reads the oldest deadline its disposal statement would delete by, with the same conditions, for the overdue gauge.',
  }),
  sqlEntry({
    path: 'prisma/sql/findOldestOrphanRetentionCase.sql',
    owner: 'compliance/retention/application',
    category: 'typedsql-query',
    requiredPatterns: [
      /FROM\s+"RetentionCase"\s+retention_case/i,
      /NOT\s+EXISTS\s+\(\s*SELECT\s+1\s+FROM\s+"RetainedIdentityHold"/i,
      /NOT\s+EXISTS\s+\(\s*SELECT\s+1\s+FROM\s+"RetainedVaultObjectHold"/i,
      /retention_case\."sourceTable"\s+=\s+'ReportCase'/i,
      /ORDER\s+BY\s+retention_case\."createdAt"\s+ASC,\s*retention_case\.id\s+ASC/i,
      /LIMIT\s+1/i,
    ],
    rationale:
      'the retention-case task reads the oldest case its disposal statement would delete, with the same conditions, for the overdue gauge.',
  }),
  sqlEntry({
    path: 'prisma/sql/findChatRealtimeReplayCursor.sql',
    owner: 'matching/chat/outbox',
    category: 'typedsql-query',
    requiredPatterns: [
      /FROM\s+"ChatRealtimeEventRecipient"/i,
      /WHERE\s+"userId"\s+=\s+\$1/i,
      /LIMIT\s+1/i,
    ],
    rationale: 'chat realtime replay cursor lookup stays in generated TypedSQL.',
  }),
  sqlEntry({
    path: 'prisma/sql/findChatRealtimeReplayEvents.sql',
    owner: 'matching/chat/outbox',
    category: 'typedsql-query',
    requiredPatterns: [
      /FROM\s+"ChatRealtimeEventRecipient"\s+AS\s+recipient/i,
      /INNER\s+JOIN\s+"ChatRealtimeOutboxEvent"/i,
      /ORDER\s+BY\s+recipient\."createdAt"\s+ASC,\s*recipient\."eventId"\s+ASC/i,
      /LIMIT\s+\$6/i,
    ],
    rationale: 'chat realtime replay listing stays ordered, bounded, and generated.',
  }),
  sqlEntry({
    path: 'prisma/sql/findNotificationLines.sql',
    owner: 'engagement/notifications/queries',
    category: 'typedsql-query',
    requiredPatterns: [
      /WHERE\s+"recipientUserId"\s+=\s+\$1/i,
      /\$4::timestamptz\s+IS\s+NULL\s+OR\s+"createdAt"\s+<=\s+\$4/i,
      /\("createdAt",\s*id\)\s+<\s+\(\$5,\s*\$6::text\)/i,
      /ORDER\s+BY\s+"createdAt"\s+DESC,\s*id\s+DESC\s+LIMIT\s+\$7::int/i,
    ],
    rationale:
      'one keyset page of a member inbox by line; a target of the given types is one line, which Prisma cannot group and page in one read.',
  }),
  sqlEntry({
    path: 'prisma/sql/countUnreadNotificationLines.sql',
    owner: 'engagement/notifications/queries',
    category: 'typedsql-query',
    requiredPatterns: [
      /COUNT\(DISTINCT\s+\("targetType",\s*"targetId"\)\)/i,
      /WHERE\s+"recipientUserId"\s+=\s+\$1\s+AND\s+"readAt"\s+IS\s+NULL/i,
    ],
    rationale: 'the unread count of a member is the number of lines the unread list holds.',
  }),
  sqlEntry({
    path: 'prisma/sql/countAuthEventsByDay.sql',
    owner: 'backoffice-api/users',
    category: 'typedsql-query',
    requiredPatterns: [
      /AT\s+TIME\s+ZONE\s+'Asia\/Seoul'/i,
      /LEAD\(account\."createdAt"\)\s+OVER\s+\(\s*PARTITION\s+BY\s+proof\."emailHash"/i,
      /owner\."ownedFrom"\s+<=\s+event\."createdAt"/i,
      /event\."createdAt"\s+>=\s+\$1\s+AND\s+event\."createdAt"\s+<\s+\$2/i,
      /GROUP\s+BY\s+1,\s*2,\s*3/i,
    ],
    rationale:
      'the backoffice counts security events by Korea date and account kind in the database; an event that names no member is given its account by the email hash of a login or sign-up.',
  }),
  sqlEntry({
    path: 'prisma/sql/findAuthEvents.sql',
    owner: 'backoffice-api/users',
    category: 'typedsql-query',
    requiredPatterns: [
      /\("createdAt",\s*"id"\)\s+<\s+\(\$4::timestamptz,\s*\$5::text\)/i,
      /ORDER\s+BY\s+"createdAt"\s+DESC,\s*"id"\s+DESC\s+LIMIT\s+\$6::int/i,
      /account\."createdAt"\s+<=\s+event\."createdAt"\s+ORDER\s+BY\s+account\."createdAt"\s+DESC/i,
    ],
    rationale:
      'one keyset page of security events for the backoffice, with the account of each event decided after the page is cut.',
  }),
  sqlEntry({
    path: 'prisma/sql/getSignupFunnel.sql',
    owner: 'backoffice-api/users',
    category: 'typedsql-query',
    requiredPatterns: [
      /member\."kind"\s+=\s+'MEMBER'\s+AND\s+member\."deletedAt"\s+IS\s+NULL/i,
      /login\."type"\s+=\s+'LOGIN_SUCCESS'/i,
      /member\."createdAt"\s+>=\s+\$1\s+AND\s+member\."createdAt"\s+<=\s+\$2/i,
    ],
    rationale:
      'the backoffice sign-up funnel counts the members of a period and their steps in one read, without monitoring or withdrawn accounts.',
  }),
  sqlEntry({
    path: 'prisma/sql/findActiveChatThreadSearchMetadata.sql',
    owner: 'matching/chat/queries',
    category: 'typedsql-query',
    requiredPatterns: [
      /FROM\s+"ConversationThread"\s+AS\s+conversation/i,
      /INNER\s+JOIN\s+"ConversationThreadMember"\s+AS\s+viewer_member/i,
      /viewer_member\."memberState"\s+=\s+'ACTIVE'::"ConversationThreadMemberState"/i,
      /target_member\."memberState"\s+=\s+'ACTIVE'::"ConversationThreadMemberState"/i,
      /conversation\."status"\s+=\s+'OPEN'::"ConversationThreadStatus"/i,
      /ANY\(\$3::text\[\]\)/i,
    ],
    rationale:
      'roommate-search summary decorates visible candidates with active OPEN chat thread state through a chat-owned generated TypedSQL query.',
  }),
  sqlEntry({
    path: 'prisma/sql/findDirectionLimitReachedMatchRequestSearchMetadata.sql',
    owner: 'matching/matches/requests',
    category: 'typedsql-query',
    requiredPatterns: [
      /FROM\s+"MatchRequest"/i,
      /"requesterParticipantId"\s+=\s+\$2/i,
      /"receiverParticipantId"\s+=\s+ANY\(\$3::text\[\]\)/i,
      /GROUP\s+BY\s+request\."receiverParticipantId"/i,
      /HAVING\s+COUNT\(\*\)\s+>=\s+5/i,
    ],
    rationale:
      'roommate-search summary decorates visible candidates whose viewer-to-target direction has exhausted match-request attempts without exposing unrelated pair history.',
  }),
  sqlEntry({
    path: 'prisma/sql/findPendingMatchRequestSearchMetadata.sql',
    owner: 'matching/matches/requests',
    category: 'typedsql-query',
    requiredPatterns: [
      /FROM\s+"MatchRequest"/i,
      /"status"\s+=\s+'PENDING'::"MatchRequestStatus"/i,
      /"expiresAt"\s+>\s+\$4/i,
      /ANY\(\$3::text\[\]\)/i,
      /ORDER\s+BY\s+request\."createdAt"\s+DESC,\s*request\."id"\s+DESC/i,
    ],
    rationale:
      'roommate-search summary decorates visible candidates with live pending match-request direction through a bounded generated TypedSQL query.',
  }),
  sqlEntry({
    path: 'prisma/sql/getActiveLoginLock.sql',
    owner: 'user/auth/login-attempts',
    category: 'db-time',
    requiredPatterns: [
      /CURRENT_TIMESTAMP/i,
      /"lockedUntil"\s+>\s+CURRENT_TIMESTAMP/i,
      /LIMIT\s+1/i,
    ],
    rationale: 'login lock remaining seconds and active predicate are evaluated with DB time.',
  }),
  sqlEntry({
    path: 'prisma/sql/getActiveVerificationRecord.sql',
    owner: 'user/auth/verification',
    category: 'db-time',
    requiredPatterns: [
      /"codeExpiresAt"\s+>\s+CURRENT_TIMESTAMP/i,
      /ORDER\s+BY\s+"issuedAt"\s+DESC/i,
      /LIMIT\s+1/i,
    ],
    rationale:
      'active verification lookup uses DB time expiry and deterministic latest-code ordering.',
  }),
  sqlEntry({
    path: 'prisma/sql/getCurrentTimestamp.sql',
    owner: 'platform/database',
    category: 'db-time',
    requiredPatterns: [
      /EXTRACT\s*\(\s*EPOCH\s+FROM\s+CURRENT_TIMESTAMP\s*\)/i,
      /DOUBLE\s+PRECISION\s+AS\s+"epochSeconds"/i,
    ],
    rationale:
      'canonical database timestamp helper returns an adapter-timezone-independent epoch value.',
  }),
  sqlEntry({
    path: 'prisma/sql/getDatabaseTableMaintenanceStats.sql',
    owner: 'platform/database',
    category: 'typedsql-query',
    requiredPatterns: [
      /FROM\s+pg_stat_user_tables/i,
      /schemaname\s*=\s*current_schema\(\)/i,
      /relname::text\s*=\s*ANY\(\$1::text\[\]\)/i,
    ],
    rationale: 'table maintenance gauges read only the listed tables of the connected schema.',
  }),
  sqlEntry({
    path: 'prisma/sql/getDatabaseReadiness.sql',
    owner: 'platform/health/checks',
    category: 'db-time',
    requiredPatterns: [
      /EXTRACT\s*\(\s*EPOCH\s+FROM\s+CURRENT_TIMESTAMP\s*\)/i,
      /FROM\s+"_prisma_migrations"/i,
      /COUNT\(\*\)\s+FILTER\s+\(\s*WHERE\s+finished_at\s+IS\s+NULL\s+AND\s+rolled_back_at\s+IS\s+NULL\s*\)::int\s+AS\s+"incompleteCount"/i,
    ],
    rationale:
      'health readiness checks connectivity, DB time, and migration metadata through one generated TypedSQL query.',
  }),
  sqlEntry({
    path: 'prisma/sql/getVerificationBackstopRetryAfterSeconds.sql',
    owner: 'user/auth/verification',
    category: 'db-time',
    requiredPatterns: [
      /COUNT\(\*\)::int\s+AS\s+"requestCount"/i,
      /MIN\("createdAt"\)\s+AS\s+"oldestRequestAt"/i,
      /CURRENT_TIMESTAMP\s+-/i,
    ],
    rationale: 'verification backstop cooldown window is filtered by DB time.',
  }),
  sqlEntry({
    path: 'prisma/sql/getVerificationRetryAfterSeconds.sql',
    owner: 'user/auth/verification',
    category: 'db-time',
    requiredPatterns: [
      /"retryAfterSeconds"/i,
      /CURRENT_TIMESTAMP/i,
      /ORDER\s+BY\s+"createdAt"\s+DESC/i,
      /LIMIT\s+1/i,
    ],
    rationale:
      'verification retry-after is calculated against DB time and latest request ordering.',
  }),
  sqlEntry({
    path: 'prisma/sql/insertAdminAuditEvent.sql',
    owner: 'backoffice-api/audit',
    category: 'typedsql-query',
    requiredPatterns: [
      /INSERT INTO "AdminAuditEvent" \( "id", "actorType", "actorAccountId", "sessionId", "accessPath", "action", "targetType", "targetId", "approvalRequestId", "result", "selfApproved", "reason", "requestId", "metadata" \) VALUES/,
      /RETURNING\s+"id"/i,
    ],
    rationale:
      'backoffice audit rows take occurredAt from the column default (DB clock): the column list leaves it out and backoffice_runtime has no INSERT privilege on it.',
  }),
  sqlEntry({
    path: 'prisma/sql/lockActiveMatchRow.sql',
    owner: 'matching/matches/active',
    category: 'db-time',
    requiredPatterns: [
      /EXTRACT\s*\(\s*EPOCH\s+FROM\s+clock_timestamp\s*\(\s*\)\s*\)/i,
      /DOUBLE\s+PRECISION\s+AS\s+"lockedAtEpochSeconds"/i,
      /FROM\s+"ActiveMatch"/i,
      /WHERE\s+id\s+=\s+\$1/i,
      /FOR\s+UPDATE/i,
    ],
    rationale:
      'active match mutation paths explicitly lock the aggregate row and take the time of their writes under that lock.',
  }),
  sqlEntry({
    path: 'prisma/sql/lockAdminAccountRow.sql',
    owner: 'backoffice-api/admin-identity',
    category: 'row-lock',
    requiredPatterns: [
      /FROM\s+"AdminAccount"/i,
      /WHERE\s+id\s+=\s+\$1/i,
      /FOR\s+NO\s+KEY\s+UPDATE/i,
    ],
    rationale: 'backoffice login attempts and credential reissues serialize on the account row.',
  }),
  sqlEntry({
    path: 'prisma/sql/lockAdminSessionRow.sql',
    owner: 'backoffice-api/admin-identity',
    category: 'row-lock',
    requiredPatterns: [
      /FROM\s+"AdminSession"/i,
      /WHERE\s+id\s+=\s+\$1/i,
      /FOR\s+NO\s+KEY\s+UPDATE/i,
    ],
    rationale: 'the expiry audit of one backoffice session is written once under its row lock.',
  }),
  sqlEntry({
    path: 'prisma/sql/lockEndedUserAccounts.sql',
    owner: 'user/account-lifecycle/retention',
    category: 'worker-claim',
    requiredPatterns: [
      /account\."deletedAt"\s+<=\s+\$1/i,
      /NOT\s+EXISTS\s+\(\s*SELECT\s+1\s+FROM\s+"SeasonParticipant"/i,
      /NOT\s+EXISTS\s+\(\s*SELECT\s+1\s+FROM\s+"RetentionCase"/i,
      /ORDER\s+BY\s+account\."deletedAt"\s+ASC,\s*account\.id\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      skipLockedPattern,
    ],
    rationale:
      'the account task locks a bounded batch of accounts withdrawn three years ago that no kept record names, skipping an account another writer has locked, before its disposal statement deletes them.',
  }),
  sqlEntry({
    path: 'prisma/sql/lockMatchRequestRow.sql',
    owner: 'matching/matches/requests',
    category: 'row-lock',
    requiredPatterns: [/FROM\s+"MatchRequest"/i, /WHERE\s+id\s+=\s+\$1/i, /FOR\s+UPDATE/i],
    rationale: 'match request mutation paths explicitly lock the aggregate row.',
  }),
  sqlEntry({
    path: 'prisma/sql/lockRetainedIdentityRow.sql',
    owner: 'compliance/retention/data-access',
    category: 'row-lock',
    requiredPatterns: [
      /FROM\s+"RetainedIdentity"/i,
      /WHERE\s+id\s+=\s+\$1/i,
      /FOR\s+NO\s+KEY\s+UPDATE/i,
    ],
    rationale:
      'a hold on an identity anchor is placed under its row lock, so the anchor disposal skips it or the writer sees it gone.',
  }),
  sqlEntry({
    path: 'prisma/sql/lockRetainedVaultObjectRow.sql',
    owner: 'compliance/retention/data-access',
    category: 'row-lock',
    requiredPatterns: [
      /FROM\s+"RetainedVaultObject"/i,
      /WHERE\s+id\s+=\s+\$1/i,
      /FOR\s+NO\s+KEY\s+UPDATE/i,
    ],
    rationale:
      'a hold on a vault object is placed under its row lock, so the vault disposal skips it or the writer sees it gone.',
  }),
  sqlEntry({
    path: 'prisma/sql/lockOrphanRetentionCases.sql',
    owner: 'compliance/retention/application',
    category: 'worker-claim',
    requiredPatterns: [
      /FROM\s+"RetentionCase"\s+retention_case/i,
      /NOT\s+EXISTS\s+\(\s*SELECT\s+1\s+FROM\s+"RetainedIdentityHold"/i,
      /NOT\s+EXISTS\s+\(\s*SELECT\s+1\s+FROM\s+"RetainedVaultObjectHold"/i,
      /retention_case\."sourceTable"\s+=\s+'ReportCase'/i,
      /ORDER\s+BY\s+retention_case\."createdAt"\s+ASC,\s*retention_case\.id\s+ASC/i,
      /LIMIT\s+\$1::int/i,
      skipLockedPattern,
    ],
    rationale:
      'the retention-case task locks a bounded batch of cases that no hold and no existing report points at, skipping a case a hold writer has locked, before its disposal statement checks them again.',
  }),
  sqlEntry({
    path: 'prisma/sql/lockRetentionCaseRow.sql',
    owner: 'compliance/retention/vault',
    category: 'row-lock',
    requiredPatterns: [
      /FROM\s+"RetentionCase"/i,
      /WHERE\s+id\s+=\s+\$1/i,
      /FOR\s+NO\s+KEY\s+UPDATE/i,
    ],
    rationale:
      'a hold is written to an existing retention case under its row lock, so the orphan case lock skips it or the writer opens a new case.',
  }),
  sqlEntry({
    path: 'prisma/sql/notifyChannel.sql',
    owner: 'engagement/notifications/outbox, user/auth/sessions',
    category: 'typedsql-query',
    requiredPatterns: [/\bpg_notify\s*\(\s*\$1,\s*\$2\s*\)/i],
    rationale:
      'the outbox writer wakes the dispatchers and the end of a session names its member, each in its own transaction: the signal goes out on commit only.',
  }),
  sqlEntry({
    path: 'prisma/sql/openNicknameReviewItems.sql',
    owner: 'moderation/data-access',
    category: 'typedsql-query',
    requiredPatterns: [
      /INSERT INTO "NicknameReviewItem" \("id", "userId", "detectedAt", "updatedAt"\)/,
      /FROM unnest\(\$1::text\[\]\)/i,
    ],
    rationale:
      'a nickname check opens every item in one statement, so the items and the audit row fit in one transaction even when a new word finds every member.',
  }),
  sqlEntry({
    path: 'prisma/sql/pruneEndedAdminInvitations.sql',
    owner: 'backoffice-api/audit-retention',
    category: 'cleanup-delete',
    requiredPatterns: [
      /FROM\s+"AdminInvitation"/i,
      /"usedAt"\s+<\s+\$1\s+OR\s+"expiresAt"\s+<\s+\$1\s+OR\s+"revokedAt"\s+<\s+\$1/i,
      /ORDER\s+BY\s+"expiresAt"\s+ASC,\s*"id"\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"AdminInvitation"\s+invitation\s+USING\s+target/i,
      /COUNT\(\*\)::int\s+AS\s+"deletedCount"/i,
    ],
    rationale:
      'backoffice cleanup step 7 deletes invitations used, expired or revoked before the seven-day cutoff in bounded batches.',
  }),
  sqlEntry({
    path: 'prisma/sql/pruneEndedAdminPasswordResets.sql',
    owner: 'backoffice-api/audit-retention',
    category: 'cleanup-delete',
    requiredPatterns: [
      /FROM\s+"AdminPasswordReset"/i,
      /"usedAt"\s+<\s+\$1\s+OR\s+"expiresAt"\s+<\s+\$1\s+OR\s+"revokedAt"\s+<\s+\$1/i,
      /ORDER\s+BY\s+"expiresAt"\s+ASC,\s*"id"\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"AdminPasswordReset"\s+reset\s+USING\s+target/i,
      /COUNT\(\*\)::int\s+AS\s+"deletedCount"/i,
    ],
    rationale:
      'backoffice cleanup step 8 deletes password reset codes used, expired or revoked before the seven-day cutoff in bounded batches.',
  }),
  sqlEntry({
    path: 'prisma/sql/pruneEndedAdminSessions.sql',
    owner: 'backoffice-api/audit-retention',
    category: 'cleanup-delete',
    requiredPatterns: [
      /FROM\s+"AdminSession"/i,
      /"revokedAt"\s+<\s+\$1\s+OR\s+"absoluteExpiresAt"\s+<\s+\$1\s+OR\s+"lastActivityAt"\s+<\s+\$1/i,
      /ORDER\s+BY\s+"lastActivityAt"\s+ASC,\s*"id"\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"AdminSession"\s+session\s+USING\s+target/i,
      /COUNT\(\*\)::int\s+AS\s+"deletedCount"/i,
    ],
    rationale:
      'backoffice cleanup step 5 deletes sessions that ended (revoked, absolute or idle expiry) before the seven-day cutoff in bounded batches.',
  }),
  sqlEntry({
    path: 'prisma/sql/pruneEndedAdminWebAuthnChallenges.sql',
    owner: 'backoffice-api/audit-retention',
    category: 'cleanup-delete',
    requiredPatterns: [
      /FROM\s+"AdminWebAuthnChallenge"/i,
      /"usedAt"\s+<\s+\$1\s+OR\s+"expiresAt"\s+<\s+\$1/i,
      /ORDER\s+BY\s+"expiresAt"\s+ASC,\s*"id"\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"AdminWebAuthnChallenge"\s+challenge\s+USING\s+target/i,
      /COUNT\(\*\)::int\s+AS\s+"deletedCount"/i,
    ],
    rationale:
      'backoffice cleanup step 6 deletes WebAuthn challenges used or expired before the seven-day cutoff in bounded batches.',
  }),
  sqlEntry({
    path: 'prisma/sql/pruneExpiredAuthRealtimeTickets.sql',
    owner: 'user/auth/operations',
    category: 'cleanup-delete',
    requiredPatterns: [
      /FROM\s+"AuthRealtimeTicket"/i,
      /ORDER\s+BY\s+"expiresAt"\s+ASC,\s*"ticketHash"\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"AuthRealtimeTicket"/i,
      /INSERT\s+INTO\s+"DataDisposalRecord"/i,
    ],
    rationale:
      'expired realtime ticket cleanup deletes bounded deterministic batches and records the count.',
  }),
  sqlEntry({
    path: 'prisma/sql/pruneExpiredAuthSessions.sql',
    owner: 'user/auth/operations',
    category: 'cleanup-delete',
    requiredPatterns: [
      /FROM\s+"AuthSession"/i,
      /ORDER\s+BY\s+COALESCE\("revokedAt",\s*"expiresAt"\)\s+ASC,\s*id\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"AuthSession"/i,
      /INSERT\s+INTO\s+"DataDisposalRecord"/i,
    ],
    rationale: 'auth session cleanup deletes bounded deterministic batches and records the count.',
  }),
  sqlEntry({
    path: 'prisma/sql/pruneExpiredChatRealtimeOutboxEvents.sql',
    owner: 'matching/chat/outbox',
    category: 'cleanup-delete',
    requiredPatterns: [
      /DELETE\s+FROM\s+"ChatRealtimeOutboxEvent"/i,
      /WHERE\s+"occurredAt"\s+<\s+\$1/i,
      /COUNT\(\*\)::int\s+AS\s+"deletedCount"/i,
    ],
    rationale: 'chat realtime outbox pruning keeps generated SQL ownership for cleanup.',
  }),
  sqlEntry({
    path: 'prisma/sql/pruneExpiredVerificationCodes.sql',
    owner: 'user/auth/operations',
    category: 'cleanup-delete',
    requiredPatterns: [
      /FROM\s+"VerificationCode"/i,
      /ORDER\s+BY\s+COALESCE\("consumedAt",\s*"codeExpiresAt"\)\s+ASC,\s*id\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"VerificationCode"/i,
      /INSERT\s+INTO\s+"DataDisposalRecord"/i,
    ],
    rationale:
      'verification code cleanup deletes bounded deterministic batches and records the count.',
  }),
  sqlEntry({
    path: 'prisma/sql/pruneOldAuthSecurityEvents.sql',
    owner: 'user/auth/operations',
    category: 'cleanup-delete',
    requiredPatterns: [
      /FROM\s+"AuthSecurityEvent"/i,
      /ORDER\s+BY\s+"createdAt"\s+ASC,\s*id\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"AuthSecurityEvent"/i,
      /INSERT\s+INTO\s+"DataDisposalRecord"/i,
    ],
    rationale:
      'auth security event cleanup deletes bounded deterministic batches and records the count.',
  }),
  sqlEntry({
    path: 'prisma/sql/pruneOldAuthVerificationMails.sql',
    owner: 'user/auth/mail',
    category: 'cleanup-delete',
    requiredPatterns: [
      /FROM\s+"AuthMailOutboxEvent"/i,
      /"mailKind"\s+IN\s+\('SIGNUP_VERIFICATION',\s*'PASSWORD_RESET_VERIFICATION',\s*'PASSWORD_CHANGE_VERIFICATION',\s*'RECOVERY_EMAIL_VERIFICATION',\s*'FIND_EMAIL_VERIFICATION'\)/i,
      /ORDER\s+BY\s+COALESCE\("completedAt",\s*"expiresAt"\)\s+ASC,\s*id\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"AuthMailOutboxEvent"/i,
      /INSERT\s+INTO\s+"DataDisposalRecord"/i,
    ],
    rationale:
      'verification code mail rows are deleted 90 days after delivery ended in bounded batches; other mail kinds go with the account row.',
  }),
  sqlEntry({
    path: 'prisma/sql/pruneOldLoginAttempts.sql',
    owner: 'user/auth/operations',
    category: 'cleanup-delete',
    requiredPatterns: [
      /FROM\s+"LoginAttempt"/i,
      /ORDER\s+BY\s+COALESCE\("lastFailedAt",\s*"updatedAt",\s*"createdAt"\)\s+ASC,\s*id\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"LoginAttempt"/i,
      /INSERT\s+INTO\s+"DataDisposalRecord"/i,
    ],
    rationale: 'login attempt cleanup deletes bounded deterministic batches and records the count.',
  }),
  sqlEntry({
    path: 'prisma/sql/pruneOldVerificationCodeRequestLogs.sql',
    owner: 'user/auth/operations',
    category: 'cleanup-delete',
    requiredPatterns: [
      /FROM\s+"VerificationCodeRequestLog"/i,
      /ORDER\s+BY\s+"createdAt"\s+ASC,\s*id\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"VerificationCodeRequestLog"/i,
      /INSERT\s+INTO\s+"DataDisposalRecord"/i,
    ],
    rationale:
      'verification request-log cleanup deletes bounded deterministic batches and records the count.',
  }),
  sqlEntry({
    path: 'prisma/sql/purgeClosedAdminApprovalRequests.sql',
    owner: 'backoffice-api/audit-retention',
    category: 'cleanup-delete',
    requiredPatterns: [
      /FROM\s+"AdminApprovalRequest"\s+request/i,
      /request\."closedAt"\s+<\s+\$1\s+OR\s+\(request\."status"\s+=\s+'PENDING'\s+AND\s+request\."expiresAt"\s+<\s+\$1\)/i,
      /event\."approvalRequestId"\s+=\s+request\."id"/i,
      /event\."targetType"\s+=\s+'ADMIN_APPROVAL_REQUEST'\s+AND\s+event\."targetId"\s+=\s+request\."id"/i,
      /assignment\."grantedByApprovalRequestId"\s+=\s+request\."id"/i,
      /assignment\."revokedByApprovalRequestId"\s+=\s+request\."id"/i,
      /ORDER\s+BY\s+COALESCE\(request\."closedAt",\s*request\."expiresAt"\)\s+ASC,\s*request\."id"\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"AdminApprovalRequest"\s+request\s+USING\s+target/i,
      /COUNT\(\*\)::int\s+AS\s+"deletedCount"/i,
    ],
    rationale:
      'backoffice cleanup step 3 deletes requests closed (or left pending and expired) before the three-year cutoff only when no audit row or role assignment still points at them.',
  }),
  sqlEntry({
    path: 'prisma/sql/purgeExpiredAdminAuditEvents.sql',
    owner: 'backoffice-api/audit-retention',
    category: 'cleanup-delete',
    requiredPatterns: [
      /FROM\s+"AdminAuditEvent"\s+WHERE\s+"occurredAt"\s+<\s+\$1/i,
      /ORDER\s+BY\s+"occurredAt"\s+ASC,\s*"id"\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"AdminAuditEvent"\s+event\s+USING\s+target/i,
      /AND\s+event\."occurredAt"\s+<\s+\$1/i,
      /COUNT\(\*\)::int\s+AS\s+"deletedCount"/i,
    ],
    rationale:
      'backoffice cleanup step 1 deletes audit rows older than the three-year cutoff in bounded batches, rechecking the cutoff on the DELETE.',
  }),
  sqlEntry({
    path: 'prisma/sql/purgeRevokedAdminRoleAssignments.sql',
    owner: 'backoffice-api/audit-retention',
    category: 'cleanup-delete',
    requiredPatterns: [
      /FROM\s+"AdminRoleAssignment"\s+assignment/i,
      /assignment\."revokedAt"\s+<\s+\$1\s+AND\s+NOT\s+EXISTS/i,
      /event\."targetType"\s+=\s+'ADMIN_ROLE_ASSIGNMENT'\s+AND\s+event\."targetId"\s+=\s+assignment\."id"/i,
      /ORDER\s+BY\s+assignment\."revokedAt"\s+ASC,\s*assignment\."id"\s+ASC/i,
      /LIMIT\s+\$2::int/i,
      /DELETE\s+FROM\s+"AdminRoleAssignment"\s+assignment\s+USING\s+target/i,
      /COUNT\(\*\)::int\s+AS\s+"deletedCount"/i,
    ],
    rationale:
      'backoffice cleanup step 2 deletes role assignments revoked before the three-year cutoff once no audit row targets them.',
  }),
  sqlEntry({
    path: 'prisma/sql/recordLoginFailure.sql',
    owner: 'user/auth/login-attempts',
    category: 'db-time',
    requiredPatterns: [
      /INSERT\s+INTO\s+"LoginAttempt"/i,
      /NOW\(\)/i,
      /ON\s+CONFLICT\s+\("emailNormalized"\)/i,
      /"lockedUntil"\s+=\s+CASE/i,
    ],
    rationale: 'login failure count and lockout timestamps are stamped with DB NOW().',
  }),
  sqlEntry({
    path: 'prisma/sql/recordVerificationCodeFailure.sql',
    owner: 'user/auth/verification',
    category: 'db-time',
    requiredPatterns: [
      /UPDATE\s+"VerificationCode"/i,
      /CURRENT_TIMESTAMP/i,
      /"codeExpiresAt"\s+>\s+CURRENT_TIMESTAMP/i,
      /RETURNING\s+"failedAttempts",\s*"consumedAt"/i,
    ],
    rationale: 'verification failure consumes exhausted records with DB time and expiry checks.',
  }),
  sqlEntry({
    path: 'prisma/sql/setTransactionStatementTimeout.sql',
    owner: 'compliance/retention/application',
    category: 'typedsql-query',
    requiredPatterns: [/SELECT\s+set_config\('statement_timeout',\s*\$1,\s*true\)/i],
    rationale:
      'retention disposal batches set a statement timeout local to their own transaction, so the pooled retention_worker connection goes back without it.',
  }),
];

function sqlEntry(input: SqlAssetInventoryEntry): SqlAssetInventoryEntry {
  return input;
}
