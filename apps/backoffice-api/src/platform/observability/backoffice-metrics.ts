import { collectDefaultMetrics, Counter, Gauge, Registry } from '@prometheus-io/client';

/**
 * Security events the alert rules read (OA-R2, OA-R5, OA-R9, OA-R12, OA-R13; `permission_denied` is a guard refusal, a burst of
 * which pages the Owner; `bulk_target_view` is a target view past one operator's hourly limit). Labels are fixed values;
 * no account, email or code ever becomes a label.
 */
export const SECURITY_EVENTS = [
  'account_locked',
  'recovery_login',
  'role_granted',
  'role_revoked',
  'self_approval',
  'bootstrap_owner_used',
  'audit_write_failed',
  'permission_denied',
  'bulk_target_view',
  'password_reset_issued',
] as const;
export type SecurityEvent = (typeof SECURITY_EVENTS)[number];

/** Legal request decisions; the kind and notice class are fixed enum values. */
export const LEGAL_DECISIONS = [
  'publish_approved',
  'publish_rejected',
  'withdraw_approved',
  'withdraw_rejected',
] as const;
export type LegalDecision = (typeof LEGAL_DECISIONS)[number];

export const RETENTION_STEPS = [
  'audit_events',
  'role_assignments',
  'approval_requests',
  'account_anonymization',
  'sessions',
  'webauthn_challenges',
  'invitations',
  'password_resets',
] as const;
export type RetentionStep = (typeof RETENTION_STEPS)[number];
/** Where a cleanup run can stop: `start` is the database clock read before the first step. */
export const RETENTION_FAILURE_POINTS = ['start', ...RETENTION_STEPS] as const;
export type RetentionFailurePoint = (typeof RETENTION_FAILURE_POINTS)[number];

/** Risk tiers as gauge label values (lowercase like every other fixed label here). */
export const OPERATIONS_RISK_TIER_LABELS = ['low', 'medium', 'high'] as const;
export type OperationsRiskTierLabel = (typeof OPERATIONS_RISK_TIER_LABELS)[number];

/** The jobs that end a suspension and delete a hidden text on time. */
export const ENFORCEMENT_JOBS = ['suspension_end', 'content_deletion'] as const;
export type EnforcementJobName = (typeof ENFORCEMENT_JOBS)[number];

const PRIVACY_REQUEST_DUE_GAUGE = 'backoffice_support_privacy_request_due_seconds';

/** One collector reading: counts and seconds only, no ticket, report or user identifiers. */
export interface OperationsQueueReading {
  readonly supportTicketWaitOldestSeconds: number;
  /** Seconds until the earliest deadline, below 0 once it passed; absent when no privacy request is open. */
  readonly privacyRequestDueSeconds?: number;
  readonly reportCases: Readonly<
    Record<
      OperationsRiskTierLabel,
      { unreviewed: number; oldestSeconds: number; newestReceivedEpochSeconds: number }
    >
  >;
}

export interface TableMaintenanceReading {
  readonly table: string;
  readonly liveTuples: number;
  readonly deadTuples: number;
  readonly lastAutovacuumEpochSeconds: number | null;
}

export class BackofficeMetrics {
  readonly registry = new Registry();
  private readonly securityEvents: Counter<'event'>;
  private readonly legalDecisions: Counter<'kind' | 'notice_class' | 'decision'>;
  private readonly retentionRows: Counter<'step'>;
  private readonly retentionFailures: Counter<'step'>;
  private readonly retentionLastSuccess: Gauge;
  private readonly retentionLastRun: Gauge;
  private readonly supportTicketWaitOldest: Gauge;
  private readonly privacyRequestDue: Gauge;
  private readonly reportCaseUnreviewed: Gauge<'risk_tier'>;
  private readonly reportCaseUnreviewedOldest: Gauge<'risk_tier'>;
  private readonly reportCaseUnreviewedNewest: Gauge<'risk_tier'>;
  private readonly operationsCollectorLastSuccess: Gauge;
  private readonly outOfBandOwnerActionRows: Gauge;
  private outOfBandOwnerActionRowsExposed = false;
  private readonly outOfBandOwnerActionJobLastSuccess: Gauge;
  private readonly disclosureRecordsLastSuccess: Gauge;
  private readonly disclosureMissingRecords: Gauge;
  private readonly enforcementJobLastSuccess: Gauge<'task'>;
  private readonly retentionHoldExecutionsOverdue: Gauge;
  private readonly retentionHoldLastRun: Gauge;
  private readonly tableDeadTupleRatio: Gauge<'table'>;
  private readonly tableDeadTuples: Gauge<'table'>;
  private readonly tableLastAutovacuum: Gauge<'table'>;

  constructor(env: string) {
    this.registry.setDefaultLabels({ service: 'backoffice-api', env });
    collectDefaultMetrics({ register: this.registry });
    this.securityEvents = new Counter({
      name: 'backoffice_security_events_total',
      help: 'Backoffice security events by kind (account lock, recovery login, role change, self approval, bootstrap, audit write failure, permission refusal, bulk target view, password reset code issued).',
      labelNames: ['event'],
      registers: [this.registry],
    });
    this.legalDecisions = new Counter({
      name: 'backoffice_legal_decisions_total',
      help: 'Legal publish and withdraw request decisions, by document kind, notice class and decision.',
      labelNames: ['kind', 'notice_class', 'decision'],
      registers: [this.registry],
    });
    this.retentionRows = new Counter({
      name: 'backoffice_retention_rows_total',
      help: 'Rows the backoffice records cleanup job deleted or anonymized, by step.',
      labelNames: ['step'],
      registers: [this.registry],
    });
    this.retentionFailures = new Counter({
      name: 'backoffice_retention_failures_total',
      help: 'Failed runs of the backoffice records cleanup job, by the step that failed (start: the database clock read).',
      labelNames: ['step'],
      registers: [this.registry],
    });
    this.retentionLastSuccess = new Gauge({
      name: 'backoffice_retention_last_success_timestamp_seconds',
      help: 'Unix time of the last cleanup run that finished every step.',
      registers: [this.registry],
    });
    this.retentionLastRun = new Gauge({
      name: 'backoffice_retention_last_run_timestamp_seconds',
      help: 'Unix time of the last cleanup run, successful or not.',
      registers: [this.registry],
    });
    this.supportTicketWaitOldest = new Gauge({
      name: 'backoffice_support_ticket_wait_oldest_seconds',
      help: 'Seconds the longest-waiting support ticket in OPEN or WAITING_OPERATOR has waited since its last message (0 when none waits).',
      registers: [this.registry],
    });
    // Exposed only while a privacy request is open: no value of it means "nothing is due".
    this.privacyRequestDue = new Gauge({
      name: PRIVACY_REQUEST_DUE_GAUGE,
      help: 'Seconds until the earliest deadline of the open privacy requests (negative once it passed; absent when none is open).',
      registers: [],
    });
    this.reportCaseUnreviewed = new Gauge({
      name: 'backoffice_report_case_unreviewed',
      help: 'Unreviewed (SUBMITTED) report cases, by risk tier.',
      labelNames: ['risk_tier'],
      registers: [this.registry],
    });
    this.reportCaseUnreviewedOldest = new Gauge({
      name: 'backoffice_report_case_unreviewed_oldest_seconds',
      help: 'Seconds the oldest unreviewed report case of each risk tier has waited since receipt (0 when none waits).',
      labelNames: ['risk_tier'],
      registers: [this.registry],
    });
    this.reportCaseUnreviewedNewest = new Gauge({
      name: 'backoffice_report_case_unreviewed_newest_received_timestamp_seconds',
      help: 'Unix time the newest unreviewed report case of each risk tier was received (0 when none waits).',
      labelNames: ['risk_tier'],
      registers: [this.registry],
    });
    this.operationsCollectorLastSuccess = new Gauge({
      name: 'backoffice_operations_collector_last_success_timestamp_seconds',
      help: 'Unix time of the last successful operations queue read; process start until the first one.',
      registers: [this.registry],
    });
    // Exposed from the first reading on: a 0 before it would make old rows look like new ones.
    this.outOfBandOwnerActionRows = new Gauge({
      name: 'backoffice_out_of_band_owner_action_rows',
      help: 'Audit rows of the out-of-band owner commands (owner revoke, password reset issue by the system actor).',
      registers: [],
    });
    this.outOfBandOwnerActionJobLastSuccess = new Gauge({
      name: 'backoffice_out_of_band_owner_action_job_last_success_timestamp_seconds',
      help: 'Unix time of the last successful out-of-band owner action read; process start until the first one.',
      registers: [this.registry],
    });
    this.disclosureRecordsLastSuccess = new Gauge({
      name: 'backoffice_disclosure_records_last_success_timestamp_seconds',
      help: 'Unix time of the last run that left no retained data refusal without its access log rows; process start until the first one.',
      registers: [this.registry],
    });
    this.disclosureMissingRecords = new Gauge({
      name: 'backoffice_disclosure_missing_records',
      help: 'Targets of refused or failed retained data requests that still lack their access log row after the last run.',
      registers: [this.registry],
    });
    this.enforcementJobLastSuccess = new Gauge({
      name: 'backoffice_enforcement_job_last_success_timestamp_seconds',
      help: 'Unix time of the last run of an enforcement job that finished every item; process start until the first one.',
      labelNames: ['task'],
      registers: [this.registry],
    });
    this.retentionHoldExecutionsOverdue = new Gauge({
      name: 'backoffice_retention_hold_executions_overdue',
      help: 'Approved retention hold requests not carried out 30 minutes after their approval, as of the last run.',
      registers: [this.registry],
    });
    this.retentionHoldLastRun = new Gauge({
      name: 'backoffice_retention_hold_last_run_timestamp_seconds',
      help: 'Unix time of the last run that counted the waiting retention hold requests; process start until the first one.',
      registers: [this.registry],
    });
    this.tableDeadTupleRatio = new Gauge({
      name: 'backoffice_db_table_dead_tuple_ratio',
      help: 'Dead tuples per live tuple of a delete-heavy admin table (pg_stat_user_tables).',
      labelNames: ['table'],
      registers: [this.registry],
    });
    this.tableDeadTuples = new Gauge({
      name: 'backoffice_db_table_dead_tuples',
      help: 'Dead tuples of a delete-heavy admin table (pg_stat_user_tables).',
      labelNames: ['table'],
      registers: [this.registry],
    });
    this.tableLastAutovacuum = new Gauge({
      name: 'backoffice_db_table_last_autovacuum_timestamp_seconds',
      help: 'Unix time of the last autovacuum of a delete-heavy admin table (pg_stat_user_tables).',
      labelNames: ['table'],
      registers: [this.registry],
    });
    // A job that never succeeds after a restart goes stale ten minutes after the start.
    this.operationsCollectorLastSuccess.set(Date.now() / 1_000);
    this.outOfBandOwnerActionJobLastSuccess.set(Date.now() / 1_000);
    this.disclosureRecordsLastSuccess.set(Date.now() / 1_000);
    for (const task of ENFORCEMENT_JOBS) {
      this.enforcementJobLastSuccess.set({ task }, Date.now() / 1_000);
    }
    this.retentionHoldLastRun.set(Date.now() / 1_000);
    for (const tier of OPERATIONS_RISK_TIER_LABELS) {
      this.reportCaseUnreviewed.set({ risk_tier: tier }, 0);
      this.reportCaseUnreviewedOldest.set({ risk_tier: tier }, 0);
      this.reportCaseUnreviewedNewest.set({ risk_tier: tier }, 0);
    }
    for (const event of SECURITY_EVENTS) {
      this.securityEvents.inc({ event }, 0);
    }
    for (const step of RETENTION_STEPS) {
      this.retentionRows.inc({ step }, 0);
    }
    for (const step of RETENTION_FAILURE_POINTS) {
      this.retentionFailures.inc({ step }, 0);
    }
  }

  securityEvent(event: SecurityEvent): void {
    this.securityEvents.inc({ event });
  }

  legalDecision(kind: string, noticeClass: string, decision: LegalDecision): void {
    this.legalDecisions.inc({ kind, notice_class: noticeClass, decision });
  }

  retentionProcessed(step: RetentionStep, rows: number): void {
    this.retentionRows.inc({ step }, rows);
  }

  /** `at` is the run's database time; a run that failed to read it leaves the last-run time. */
  retentionFailed(step: RetentionFailurePoint, at: Date | null): void {
    this.retentionFailures.inc({ step });
    if (at) {
      this.retentionLastRun.set(at.getTime() / 1_000);
    }
  }

  retentionSucceeded(at: Date): void {
    this.retentionLastSuccess.set(at.getTime() / 1_000);
    this.retentionLastRun.set(at.getTime() / 1_000);
  }

  /** Sets every queue gauge from one reading, then the success time (`at` is the database time). */
  operationsQueueRead(reading: OperationsQueueReading, at: Date): void {
    this.supportTicketWaitOldest.set(reading.supportTicketWaitOldestSeconds);
    this.registry.removeSingleMetric(PRIVACY_REQUEST_DUE_GAUGE);
    if (reading.privacyRequestDueSeconds !== undefined) {
      this.privacyRequestDue.set(reading.privacyRequestDueSeconds);
      this.registry.registerMetric(this.privacyRequestDue);
    }
    for (const tier of OPERATIONS_RISK_TIER_LABELS) {
      const line = reading.reportCases[tier];
      this.reportCaseUnreviewed.set({ risk_tier: tier }, line.unreviewed);
      this.reportCaseUnreviewedOldest.set({ risk_tier: tier }, line.oldestSeconds);
      this.reportCaseUnreviewedNewest.set({ risk_tier: tier }, line.newestReceivedEpochSeconds);
    }
    this.operationsCollectorLastSuccess.set(at.getTime() / 1_000);
  }

  /** Sets the out-of-band owner action count, then the success time (`at` is the database time). */
  outOfBandOwnerActionsRead(rows: number, at: Date): void {
    this.outOfBandOwnerActionRows.set(rows);
    if (!this.outOfBandOwnerActionRowsExposed) {
      this.registry.registerMetric(this.outOfBandOwnerActionRows);
      this.outOfBandOwnerActionRowsExposed = true;
    }
    this.outOfBandOwnerActionJobLastSuccess.set(at.getTime() / 1_000);
  }

  /** Sets the targets a disclosure records run left without a row; only a run that left none counts as a success. */
  disclosureRecordsChecked(missing: number, at: Date): void {
    this.disclosureMissingRecords.set(missing);
    if (missing === 0) {
      this.disclosureRecordsLastSuccess.set(at.getTime() / 1_000);
    }
  }

  /** `at` is the database time the run started from. */
  enforcementJobSucceeded(task: EnforcementJobName, at: Date): void {
    this.enforcementJobLastSuccess.set({ task }, at.getTime() / 1_000);
  }

  /** Sets how many approved hold requests wait too long, then the time of the count (`at` is the database time). */
  retentionHoldsChecked(overdue: number, at: Date): void {
    this.retentionHoldExecutionsOverdue.set(overdue);
    this.retentionHoldLastRun.set(at.getTime() / 1_000);
  }

  tableMaintenance(rows: readonly TableMaintenanceReading[]): void {
    for (const row of rows) {
      const labels = { table: row.table };
      this.tableDeadTupleRatio.set(labels, row.deadTuples / Math.max(row.liveTuples, 1));
      this.tableDeadTuples.set(labels, row.deadTuples);
      if (row.lastAutovacuumEpochSeconds !== null) {
        this.tableLastAutovacuum.set(labels, row.lastAutovacuumEpochSeconds);
      }
    }
  }

  contentType(): string {
    return this.registry.contentType;
  }

  async render(): Promise<string> {
    return this.registry.metrics();
  }
}
