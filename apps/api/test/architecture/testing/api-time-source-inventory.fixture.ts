export const productionDatePattern = /\bnew\s+Date\s*\(|\bDate\.now\s*\(/;
export const sqlTimePattern = /\bCURRENT_TIMESTAMP\b|\bNOW\s*\(|\bclock_timestamp\s*\(/i;

export const allowedTimeSourceCategories = [
  'business-db-now',
  'cache-ttl',
  'date-arithmetic',
  'dispatcher-default',
  'duration-metric',
  'parser',
  'response-timestamp',
] as const;

type TimeSourceCategory = (typeof allowedTimeSourceCategories)[number];

interface TimeSourceInventoryEntry {
  path: string;
  owner: string;
  category: TimeSourceCategory;
  rationale: string;
}

interface SqlTimeInventoryEntry {
  path: string;
  owner: string;
  rationale: string;
}

export const productionDateUsageInventory: readonly TimeSourceInventoryEntry[] = [
  entry({
    path: 'src/app/bootstrap/prepare-runtime-environment.ts',
    owner: 'app/bootstrap',
    category: 'response-timestamp',
    rationale:
      'bootstrap receipt records completion time for readiness evidence and accepts an injectable clock in tests.',
  }),
  entry({
    path: 'src/platform/background-jobs/background-job-metrics.service.ts',
    owner: 'platform/background-jobs',
    category: 'duration-metric',
    rationale:
      'the last-success gauge records wall-clock seconds for staleness alerts; it is not a persisted business time.',
  }),
  entry({
    path: 'src/user/auth/verification/request/auth-verification-timing.policy.ts',
    owner: 'user/auth/verification',
    category: 'duration-metric',
    rationale:
      'auth instrumentation measures elapsed duration; it is not a persisted business time.',
  }),
  entry({
    path: 'src/compliance/legal/queries/legal-published-version.reader.ts',
    owner: 'compliance/legal',
    category: 'date-arithmetic',
    rationale:
      'when the database read fails, the memory answer adds monotonic elapsed time to the last database-now; it never reads the server wall clock.',
  }),
  entry({
    path: 'src/compliance/legal/queries/legal-revision-notice.query.ts',
    owner: 'compliance/legal',
    category: 'parser',
    rationale:
      'revision notice query parses the KST calendar date of the database-now it receives into the @db.Date comparison value; it never reads the server wall clock.',
  }),
  entry({
    path: 'src/compliance/legal/queries/privacy-policy-rows.reader.ts',
    owner: 'compliance/legal',
    category: 'cache-ttl',
    rationale:
      'the answer whether the privacy policy discloses the rows is held for a short time by the process clock; it is not a persisted business time.',
  }),
  entry({
    path: 'src/compliance/retention/catalogue/retention-periods.ts',
    owner: 'compliance/retention/catalogue',
    category: 'date-arithmetic',
    rationale:
      'the start of the enforcement record window is derived from the deletion time the caller passes in.',
  }),
  entry({
    path: 'src/user/account-lifecycle/retention/user-account-disposal.task.ts',
    owner: 'user/account-lifecycle/retention',
    category: 'date-arithmetic',
    rationale:
      'the disposal cutoff and deadline are derived from the database-now the retention sweep passes in.',
  }),
  entry({
    path: 'src/app/restore-replay/restore-replay-accounts.ts',
    owner: 'app/restore-replay',
    category: 'parser',
    rationale:
      'the restore replay account file carries each original withdrawal time as a UTC ISO string; the parser only turns that text into a Date and never reads the server wall clock.',
  }),
  entry({
    path: 'src/platform/mail/ses-credentials-file.ts',
    owner: 'platform/mail',
    category: 'parser',
    rationale:
      'the SES credential file carries its Expiration as an ISO string; the reader parses it into a Date and only compares it to an injectable now whose default is the wall clock.',
  }),
  entry({
    path: 'src/user/auth/operations/cleanup/auth-retention-disposal.tasks.ts',
    owner: 'user/auth/operations',
    category: 'date-arithmetic',
    rationale:
      'disposal cutoffs and deadlines are derived from the database-now the retention sweep passes in.',
  }),
  entry({
    path: 'src/user/auth/mail/auth-mail-outbox-writer.service.ts',
    owner: 'user/auth/mail',
    category: 'date-arithmetic',
    rationale:
      'password-change mail expiry is derived from the explicit transaction-scoped now supplied by the owning credential command.',
  }),
  entry({
    path: 'src/user/auth/mail/auth-mail-outbox.repository.ts',
    owner: 'user/auth/mail',
    category: 'date-arithmetic',
    rationale:
      'outbox stale-claim cutoff is derived from the explicit dispatcher-owned now supplied to the repository.',
  }),
  entry({
    path: 'src/user/auth/sessions/issue-session.command.ts',
    owner: 'user/auth/sessions',
    category: 'date-arithmetic',
    rationale:
      'session TTL values are calculated from PrismaService.getDatabaseNow() issued/database time.',
  }),
  entry({
    path: 'src/user/auth/sessions/current-session.query.ts',
    owner: 'user/auth/sessions',
    category: 'date-arithmetic',
    rationale: 'the grace after the first use of renewed tokens is calculated from databaseNow.',
  }),
  entry({
    path: 'src/user/auth/sessions/renew-session.command.ts',
    owner: 'user/auth/sessions',
    category: 'date-arithmetic',
    rationale: 'renewal rotation TTL values are calculated from transaction-scoped databaseNow.',
  }),
  entry({
    path: 'src/user/auth/sessions/session-lifecycle.policy.ts',
    owner: 'user/auth/sessions',
    category: 'date-arithmetic',
    rationale:
      'session lifecycle policy accepts an injectable now and compares persisted session timestamps.',
  }),
  entry({
    path: 'src/user/auth/verification/auth-verification.service.ts',
    owner: 'user/auth/verification',
    category: 'duration-metric',
    rationale:
      'verification instrumentation measures elapsed duration; it is not persisted business time.',
  }),
  entry({
    path: 'src/user/auth/verification/request/auth-verification-request.repository.ts',
    owner: 'user/auth/verification',
    category: 'date-arithmetic',
    rationale:
      'verification code expiry is derived from the database-issued timestamp supplied to the transaction.',
  }),
  entry({
    path: 'src/user/auth/verification/challenge/auth-verification-challenge.repository.ts',
    owner: 'user/auth/verification/challenge',
    category: 'date-arithmetic',
    rationale:
      'verification grant expiry is derived from the database verification timestamp inside the challenge transaction.',
  }),
  entry({
    path: 'src/matching/chat/application/chat.service.ts',
    owner: 'matching/chat/application',
    category: 'parser',
    rationale: 'chat facade rehydrates lifecycle event timestamps from persisted event payloads.',
  }),
  entry({
    path: 'src/matching/chat/outbox/chat-realtime-outbox.repository.ts',
    owner: 'matching/chat/outbox',
    category: 'date-arithmetic',
    rationale: 'outbox lease and replay cutoffs are derived from an explicit caller-supplied now.',
  }),
  entry({
    path: 'src/matching/chat/outbox/chat-realtime-outbox.service.ts',
    owner: 'matching/chat/outbox',
    category: 'dispatcher-default',
    rationale:
      'outbox event creation accepts occurredAt and keeps a testable fallback for dispatcher-owned events.',
  }),
  entry({
    path: 'src/matching/chat/outbox/chat-realtime-replay.service.ts',
    owner: 'matching/chat/outbox',
    category: 'date-arithmetic',
    rationale: 'replay window cutoff is derived from an explicit caller-supplied now.',
  }),
  entry({
    path: 'src/matching/chat/queries/chat-thread-list-cursor.ts',
    owner: 'matching/chat/queries',
    category: 'parser',
    rationale:
      'query cursor decodes an ISO timestamp string; it does not create source-of-truth time.',
  }),
  entry({
    path: 'src/safety/enforcements/queries/enforcement-notice-list.cursor.ts',
    owner: 'safety/enforcements',
    category: 'parser',
    rationale:
      'enforcement notice cursor decodes an ISO updatedAt timestamp string for pagination only.',
  }),
  entry({
    path: 'src/safety/enforcements/policies/registration-block.policy.ts',
    owner: 'safety/enforcements',
    category: 'date-arithmetic',
    rationale:
      'registration block ends are derived from the explicit deletion time and sanction ends; the start of the rule is a fixed literal.',
  }),
  entry({
    path: 'src/safety/queries/record-year.ts',
    owner: 'safety',
    category: 'date-arithmetic',
    rationale:
      'the bounds of a year in Korean time derive from the year asked for and the times of the records.',
  }),
  entry({
    path: 'src/safety/retention/safety-record-disposal.tasks.ts',
    owner: 'safety/retention',
    category: 'date-arithmetic',
    rationale:
      'the disposal cutoff and deadline derive from the explicit database now of the sweep.',
  }),
  entry({
    path: 'src/safety/reports/commands/create-report.command.ts',
    owner: 'safety/reports',
    category: 'date-arithmetic',
    rationale: 'the rate limit look-back start derives from the database now of the write.',
  }),
  entry({
    path: 'src/safety/reports/policies/report-rate-limit.policy.ts',
    owner: 'safety/reports',
    category: 'date-arithmetic',
    rationale:
      'the time a full window frees a place derives from report receipt times and explicit now input.',
  }),
  entry({
    path: 'src/safety/reports/queries/report-list.cursor.ts',
    owner: 'safety/reports',
    category: 'parser',
    rationale: 'report list cursor decodes an ISO receivedAt timestamp string for pagination only.',
  }),
  entry({
    path: 'src/platform/realtime/transport/realtime-allow-request-limiter.ts',
    owner: 'platform/realtime',
    category: 'cache-ttl',
    rationale:
      'in-memory realtime allow limiter uses a monotonic-ish process clock for local rate limiting only.',
  }),
  entry({
    path: 'src/matching/chat/realtime/chat-realtime-dispatcher.service.ts',
    owner: 'matching/chat/realtime',
    category: 'dispatcher-default',
    rationale:
      'dispatcher accepts injected now and uses a fallback only for worker claim/retry scheduling.',
  }),
  entry({
    path: 'src/matching/chat/realtime/chat-realtime-rate-limiter.service.ts',
    owner: 'matching/chat/realtime',
    category: 'cache-ttl',
    rationale: 'in-memory realtime rate limiter uses process time for local throttling only.',
  }),
  entry({
    path: 'src/platform/realtime/connection/realtime-connection-limiter.service.ts',
    owner: 'platform/realtime',
    category: 'cache-ttl',
    rationale: 'in-memory realtime connection limiter uses process time for local throttling only.',
  }),
  entry({
    path: 'src/user/auth/realtime-tickets/auth-realtime-ticket.repository.ts',
    owner: 'user/auth/realtime-tickets',
    category: 'date-arithmetic',
    rationale:
      'realtime ticket expiry adds the TTL to the database clock read once, so every API instance judges it alike.',
  }),
  entry({
    path: 'src/platform/realtime/observability/realtime.metrics.ts',
    owner: 'platform/realtime',
    category: 'response-timestamp',
    rationale:
      'metrics last-failure timestamp is an operational response/telemetry value, not domain state.',
  }),
  entry({
    path: 'src/matching/chat/retention/conversation-retained-body.service.ts',
    owner: 'matching/chat/retention',
    category: 'parser',
    rationale:
      'retained body service rehydrates archived event timestamps from persisted retention payloads.',
  }),
  entry({
    path: 'src/matching/dormitories/selection-catalog/prisma-dormitory-selection-catalog.adapter.ts',
    owner: 'matching/dormitories/selection-catalog',
    category: 'date-arithmetic',
    rationale: 'selection catalog derives UTC date bounds from explicit KST domain date input.',
  }),
  entry({
    path: 'src/platform/health/checks/database-health.check.ts',
    owner: 'platform/health/checks',
    category: 'duration-metric',
    rationale: 'readiness DB check uses process time only to report elapsed probe duration.',
  }),
  entry({
    path: 'src/platform/health/checks/health-check-result.ts',
    owner: 'platform/health/checks',
    category: 'response-timestamp',
    rationale:
      'readiness check result timestamp and elapsedMs are response metadata only, not persisted business time.',
  }),
  entry({
    path: 'src/platform/health/checks/runtime-bootstrap-health.check.ts',
    owner: 'platform/health/checks',
    category: 'duration-metric',
    rationale: 'readiness receipt check uses process time only for internal probe duration.',
  }),
  entry({
    path: 'src/platform/health/health.service.ts',
    owner: 'platform/health',
    category: 'duration-metric',
    rationale: 'readiness coordinator measures only the process-local probe duration.',
  }),
  entry({
    path: 'src/platform/health/presenters/health-response.presenter.ts',
    owner: 'platform/health/presenters',
    category: 'response-timestamp',
    rationale:
      'health response timestamp is response metadata only and is not persisted business time.',
  }),
  entry({
    path: 'src/app/lifecycle/adapters/season-boundary-schedule.adapter.ts',
    owner: 'app/lifecycle/adapters',
    category: 'parser',
    rationale:
      'scheduler adapter converts configured KST local dates into Date values for cron boundaries.',
  }),
  entry({
    path: 'src/app/lifecycle/retention-sweep.scheduler.ts',
    owner: 'app/lifecycle',
    category: 'duration-metric',
    rationale:
      'retention sweep scheduler measures elapsed run duration for observability only; the tasks receive the database-now.',
  }),
  entry({
    path: 'src/matching/matches/active/persistence/active-match-locks.ts',
    owner: 'matching/matches/active',
    category: 'business-db-now',
    rationale: 'parses the DB time that the active match row lock returns.',
  }),
  entry({
    path: 'src/matching/matches/active/presenters/active-match.presenter.ts',
    owner: 'matching/matches/active',
    category: 'date-arithmetic',
    rationale: 'presenter converts room-selection local date into response timestamp metadata.',
  }),
  entry({
    path: 'src/matching/matches/history/application/match-history-query.service.ts',
    owner: 'matching/matches/history',
    category: 'date-arithmetic',
    rationale: 'history query derives a date-only cutoff from explicit query now input.',
  }),
  entry({
    path: 'src/matching/matches/history/materialization/ended-season-history.loader.ts',
    owner: 'matching/matches/history',
    category: 'date-arithmetic',
    rationale:
      'ended-season loader derives a date-only cutoff from explicit materialization now input.',
  }),
  entry({
    path: 'src/matching/matches/history/materialization/match-history-materialization.policy.ts',
    owner: 'matching/matches/history',
    category: 'date-arithmetic',
    rationale: 'history materialization policy converts season end date into a KST boundary Date.',
  }),
  entry({
    path: 'src/matching/matches/overview/current-match-activity.presenter.ts',
    owner: 'matching/matches/overview',
    category: 'parser',
    rationale:
      'current activity presenter parses contract ISO timestamps only for deterministic ordering.',
  }),
  entry({
    path: 'src/matching/matches/requests/policies/match-request-expiration.policy.ts',
    owner: 'matching/matches/requests',
    category: 'date-arithmetic',
    rationale:
      'match request expiration is calculated from explicit request/room-selection reference dates.',
  }),
  entry({
    path: 'src/moderation/moderation.service.ts',
    owner: 'moderation',
    category: 'cache-ttl',
    rationale:
      'moderation cache expiry is process-local memoization and is not persisted product time.',
  }),
  entry({
    path: 'src/platform/observability/logging/app-logger.service.ts',
    owner: 'platform/observability',
    category: 'response-timestamp',
    rationale: 'structured logger emits operational log timestamps for observability only.',
  }),
  entry({
    path: 'src/engagement/notifications/mail/notification-mail-dispatcher.service.ts',
    owner: 'engagement/notifications/mail',
    category: 'date-arithmetic',
    rationale:
      'notification mail retry time is derived from the database time or the injected dispatcher now.',
  }),
  entry({
    path: 'src/engagement/notifications/mail/notification-mail-outbox.repository.ts',
    owner: 'engagement/notifications/mail',
    category: 'date-arithmetic',
    rationale: 'notification mail lease cutoff is derived from explicit dispatcher now input.',
  }),
  entry({
    path: 'src/engagement/notifications/outbox/notification-dispatcher.service.ts',
    owner: 'engagement/notifications/outbox',
    category: 'dispatcher-default',
    rationale:
      'notification dispatcher accepts injected now and uses fallback only for worker claim/retry scheduling.',
  }),
  entry({
    path: 'src/engagement/notifications/outbox/notification-outbox.repository.ts',
    owner: 'engagement/notifications/outbox',
    category: 'date-arithmetic',
    rationale: 'notification outbox lease cutoff is derived from explicit dispatcher now input.',
  }),
  entry({
    path: 'src/engagement/notifications/queries/notification-list-cursor.ts',
    owner: 'engagement/notifications/queries',
    category: 'parser',
    rationale:
      'notification cursor decodes an ISO timestamp string; it does not create source-of-truth time.',
  }),
  entry({
    path: 'src/engagement/notifications/commands/mark-notifications-read.command.ts',
    owner: 'engagement/notifications/commands',
    category: 'parser',
    rationale:
      'reading a target decodes the ISO time the member saw; readAt itself is the database time.',
  }),
  entry({
    path: 'src/engagement/notifications/retention/user-notification-disposal.task.ts',
    owner: 'engagement/notifications/retention',
    category: 'date-arithmetic',
    rationale:
      'the disposal cutoff and deadline are derived from the database-now the retention sweep passes in.',
  }),
  entry({
    path: 'src/engagement/product-metrics/closing/close-product-metric-periods.command.ts',
    owner: 'engagement/product-metrics/closing',
    category: 'date-arithmetic',
    rationale:
      'the end of the window a signup source is read in derives from the end of the day it counts.',
  }),
  entry({
    path: 'src/engagement/product-metrics/closing/closing-plan.policy.ts',
    owner: 'engagement/product-metrics/closing',
    category: 'date-arithmetic',
    rationale:
      'the Korean days and weeks to count derive from the database-now the lifecycle sweep passes in.',
  }),
  entry({
    path: 'src/engagement/product-metrics/retention/product-metrics-disposal.tasks.ts',
    owner: 'engagement/product-metrics/retention',
    category: 'date-arithmetic',
    rationale:
      'the disposal cutoff and deadline are derived from the database-now the retention sweep passes in.',
  }),
  entry({
    path: 'src/engagement/notices/queries/global-notice-list.cursor.ts',
    owner: 'engagement/notices/queries',
    category: 'parser',
    rationale:
      'global notice cursor decodes an ISO timestamp string; it does not create source-of-truth time.',
  }),
  entry({
    path: 'src/engagement/notices/cache/global-notice.cache.ts',
    owner: 'engagement/notices/cache',
    category: 'cache-ttl',
    rationale:
      'the end of the scheduled-start search is the database-now plus the reuse time; it never reads the server wall clock.',
  }),
  entry({
    path: 'src/engagement/notices/repositories/notice-dismissal.repository.ts',
    owner: 'engagement/notices/repositories',
    category: 'date-arithmetic',
    rationale:
      'the start of the just-withdrawn window is the database-now minus the given length; it never reads the server wall clock.',
  }),
  entry({
    path: 'src/platform/database/prisma.service.ts',
    owner: 'platform/database',
    category: 'business-db-now',
    rationale:
      'PrismaService.getDatabaseNow() is the canonical DB timestamp wrapper and parses DB row values.',
  }),
  entry({
    path: 'src/platform/http/api-exception.filter.ts',
    owner: 'platform/http',
    category: 'response-timestamp',
    rationale: 'exception timestamp is response metadata only and is not persisted business time.',
  }),
  entry({
    path: 'src/platform/time/kst-date.ts',
    owner: 'platform/time',
    category: 'date-arithmetic',
    rationale:
      'KST helper converts explicit dates and local date strings without owning product time policy.',
  }),
  entry({
    path: 'src/compliance/retention/account-carryovers/account-carryover.repository.ts',
    owner: 'compliance/retention/account-carryovers',
    category: 'date-arithmetic',
    rationale:
      'the last day a link is kept and the oldest measure that counts are derived from the explicit withdrawal or sweep time.',
  }),
  entry({
    path: 'src/compliance/retention/account-carryovers/withdrawal-records-effective-at.ts',
    owner: 'compliance/retention/account-carryovers',
    category: 'parser',
    rationale:
      'the fixed time the records start at is parsed once; callers compare the database-now with it.',
  }),
  entry({
    path: 'src/engagement/member-feedback/retention/member-feedback-disposal.task.ts',
    owner: 'engagement/member-feedback/retention',
    category: 'date-arithmetic',
    rationale:
      'the disposal cutoff and deadline are derived from the database-now the retention sweep passes in.',
  }),
  entry({
    path: 'src/user/account-lifecycle/account-deletion/account-deletion.service.ts',
    owner: 'user/account-lifecycle/account-deletion',
    category: 'parser',
    rationale:
      'the withdrawal time the committed deletion answers with is parsed back to compare it with the start of the records.',
  }),
  entry({
    path: 'src/compliance/retention/archive-jobs/archive-job-transition.policy.ts',
    owner: 'compliance/retention/archive-jobs',
    category: 'date-arithmetic',
    rationale: 'archive retry scheduling is derived from explicit worker now input.',
  }),
  entry({
    path: 'src/compliance/retention/archive-jobs/archive-job.payload.ts',
    owner: 'compliance/retention/archive-jobs',
    category: 'parser',
    rationale: 'archive payload parsing reads the deletion time from the explicit payload date.',
  }),
  entry({
    path: 'src/compliance/retention/archive-jobs/archive-job.repository.ts',
    owner: 'compliance/retention/archive-jobs',
    category: 'date-arithmetic',
    rationale: 'archive job claim lease is derived from explicit worker now input.',
  }),
  entry({
    path: 'src/compliance/retention/application/retention-core-disposal.tasks.ts',
    owner: 'compliance/retention/application',
    category: 'date-arithmetic',
    rationale:
      'disposal record cutoff and deadline are derived from the explicit sweep now and the stored KST disposal date.',
  }),
  entry({
    path: 'src/compliance/retention/application/retention-sweep.service.ts',
    owner: 'compliance/retention/application',
    category: 'parser',
    rationale:
      'retention sweep service parses the ISO deadline a disposal run returns to compute how overdue it is against the given now.',
  }),
  entry({
    path: 'src/compliance/retention/retained-identities/retained-identity-decision.policy.ts',
    owner: 'compliance/retention/retained-identities',
    category: 'date-arithmetic',
    rationale: 'retained identity hold dates are derived from explicit deletion date input.',
  }),
  entry({
    path: 'src/matching/seasons/operations/clear-season-override.command.ts',
    owner: 'matching/seasons/operations',
    category: 'parser',
    rationale: 'operation command parses expectedUpdatedAt for optimistic concurrency input only.',
  }),
  entry({
    path: 'src/matching/seasons/operations/season-operational-metrics.service.ts',
    owner: 'matching/seasons/operations',
    category: 'response-timestamp',
    rationale:
      'season operational metrics timestamp is operator-facing telemetry and accepts recordedAt input.',
  }),
  entry({
    path: 'src/matching/seasons/operations/season-operations.policy.ts',
    owner: 'matching/seasons/operations',
    category: 'parser',
    rationale: 'season operations policy parses request timestamps to validate schedule ordering.',
  }),
  entry({
    path: 'src/matching/seasons/operations/update-season-override.command.ts',
    owner: 'matching/seasons/operations',
    category: 'parser',
    rationale: 'operation command parses override and expectedUpdatedAt request fields.',
  }),
  entry({
    path: 'src/matching/seasons/operations/update-season-schedule.command.ts',
    owner: 'matching/seasons/operations',
    category: 'parser',
    rationale: 'operation command parses schedule dates and expectedUpdatedAt request fields.',
  }),
  entry({
    path: 'src/matching/seasons/runtime/current-season-context.query.ts',
    owner: 'matching/seasons/runtime',
    category: 'duration-metric',
    rationale: 'current season context query measures elapsed duration for query telemetry only.',
  }),
  entry({
    path: 'src/matching/seasons/runtime/season-runtime.policy.ts',
    owner: 'matching/seasons/runtime',
    category: 'parser',
    rationale:
      'runtime policy parses persisted override timestamps for comparison against explicit reference time.',
  }),
  entry({
    path: 'src/matching/season-participants/profile-history/get-previous-season-profile.query.ts',
    owner: 'matching/season-participants/profile-history',
    category: 'date-arithmetic',
    rationale:
      'previous profile query derives ended-season lookup windows from explicit query now input.',
  }),
  entry({
    path: 'src/safety/blocks/queries/block-list.query.ts',
    owner: 'safety/blocks',
    category: 'parser',
    rationale:
      'block list cursor decodes an ISO timestamp string; it does not create source-of-truth time.',
  }),
  entry({
    path: 'src/safety/blocks/retention/user-block-disposal.task.ts',
    owner: 'safety/blocks',
    category: 'date-arithmetic',
    rationale:
      'the disposal cutoff and deadline are derived from the database-now the retention sweep passes in.',
  }),
  entry({
    path: 'src/matching/bookmarks/queries/bookmark-list.query.ts',
    owner: 'matching/bookmarks',
    category: 'parser',
    rationale:
      'bookmark list cursor decodes an ISO timestamp string; it does not create source-of-truth time.',
  }),
  entry({
    path: 'src/engagement/support/commands/close-idle-support-tickets.command.ts',
    owner: 'engagement/support/commands',
    category: 'date-arithmetic',
    rationale: 'the 14-day cutoff derives from the database-now the lifecycle sweep passes in.',
  }),
  entry({
    path: 'src/engagement/support/commands/append-support-ticket-message.command.ts',
    owner: 'engagement/support/commands',
    category: 'date-arithmetic',
    rationale: 'the reply limit look-back start derives from the database now of the write.',
  }),
  entry({
    path: 'src/engagement/support/commands/create-support-ticket.command.ts',
    owner: 'engagement/support/commands',
    category: 'date-arithmetic',
    rationale: 'the rate limit look-back start derives from the database now of the write.',
  }),
  entry({
    path: 'src/engagement/support/retention/support-ticket-disposal.tasks.ts',
    owner: 'engagement/support/retention',
    category: 'date-arithmetic',
    rationale:
      'disposal cutoffs and deadlines are derived from the database-now the retention sweep passes in.',
  }),
  entry({
    path: 'src/engagement/support/policies/support-ticket-rate-limit.policy.ts',
    owner: 'engagement/support/policies',
    category: 'date-arithmetic',
    rationale:
      'the time a full window frees a place derives from ticket creation times and explicit now input.',
  }),
  entry({
    path: 'src/engagement/support/queries/support-ticket-list.cursor.ts',
    owner: 'engagement/support/queries',
    category: 'parser',
    rationale:
      'support ticket cursor decodes an ISO timestamp string; it does not create source-of-truth time.',
  }),
  entry({
    path: 'src/user/profiles/identity/academic/academic-college-change-allowance.repository.ts',
    owner: 'user/profiles/identity/academic',
    category: 'date-arithmetic',
    rationale: 'college-change allowance derives a date-only cutoff from explicit now input.',
  }),
];

export const sqlTimeUsageInventory: readonly SqlTimeInventoryEntry[] = [
  sqlEntry({
    path: 'prisma/sql/addEntrySignal.sql',
    owner: 'engagement/product-metrics/signals',
    rationale: 'an entry signal counts on the Korean day of the DB clock.',
  }),
  sqlEntry({
    path: 'prisma/sql/consumeAuthRealtimeTicket.sql',
    owner: 'user/auth/realtime-tickets',
    rationale:
      'realtime ticket consumption deletes the row only before its expiry by DB CURRENT_TIMESTAMP.',
  }),
  sqlEntry({
    path: 'prisma/sql/getActiveLoginLock.sql',
    owner: 'user/auth/login-attempts',
    rationale: 'login lock remaining time and active lock predicate are DB-time based.',
  }),
  sqlEntry({
    path: 'prisma/sql/getActiveVerificationRecord.sql',
    owner: 'user/auth/verification',
    rationale: 'active verification lookup uses DB CURRENT_TIMESTAMP for expiry.',
  }),
  sqlEntry({
    path: 'prisma/sql/getDatabaseReadiness.sql',
    owner: 'platform/health/checks',
    rationale: 'readiness combines DB clock and migration baseline in one TypedSQL probe.',
  }),
  sqlEntry({
    path: 'prisma/sql/getCurrentTimestamp.sql',
    owner: 'platform/database',
    rationale: 'canonical DB now helper used by PrismaService.getDatabaseNow().',
  }),
  sqlEntry({
    path: 'prisma/sql/getVerificationBackstopRetryAfterSeconds.sql',
    owner: 'user/auth/verification',
    rationale: 'verification backstop cooldown window is filtered with DB CURRENT_TIMESTAMP.',
  }),
  sqlEntry({
    path: 'prisma/sql/getVerificationRetryAfterSeconds.sql',
    owner: 'user/auth/verification',
    rationale: 'verification cooldown retry-after is calculated against DB CURRENT_TIMESTAMP.',
  }),
  sqlEntry({
    path: 'prisma/sql/lockActiveMatchRow.sql',
    owner: 'matching/matches/active',
    rationale:
      'the time of an unmatch write is read under the active match lock, not at the start.',
  }),
  sqlEntry({
    path: 'prisma/sql/recordLoginFailure.sql',
    owner: 'user/auth/login-attempts',
    rationale: 'login failure attempts and lockout timestamps are stamped with DB NOW().',
  }),
  sqlEntry({
    path: 'prisma/sql/recordVerificationCodeFailure.sql',
    owner: 'user/auth/verification',
    rationale: 'verification failure consume/expiry logic is evaluated with DB CURRENT_TIMESTAMP.',
  }),
];

function entry(input: TimeSourceInventoryEntry): TimeSourceInventoryEntry {
  return input;
}

function sqlEntry(input: SqlTimeInventoryEntry): SqlTimeInventoryEntry {
  return input;
}
