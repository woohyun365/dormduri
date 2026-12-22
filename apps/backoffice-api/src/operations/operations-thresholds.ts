/**
 * Operations thresholds (Owner BO-Q6, BO-Q10, BO-Q13). The overview API and the alert rules in
 * `infra/observability/prometheus/rules/operations-alerts.yml` use the same values; a unit test
 * compares the rule file against this object, so change both together.
 */
export const OPERATIONS_THRESHOLDS = {
  /** An open ticket waiting for an operator for longer than this is over the line. */
  supportTicketWaitSeconds: 24 * 60 * 60,
  /** An unreviewed report of any risk tier waiting longer than this is over the line. */
  reportCaseWaitSeconds: 24 * 60 * 60,
  /** An unreviewed high-risk report waiting longer than this is over the line. */
  highRiskReportWaitSeconds: 4 * 60 * 60,
  /** More unreviewed high-risk reports than this pages at once, without a wait. */
  highRiskReportUnreviewedAbove: 0,
  /** A high-risk report received within this window while others are still unreviewed pages again. */
  highRiskReportAddedWindowSeconds: 3 * 60,
  /** An open privacy request with less than this left until its ten-day deadline pages (SC-R4). */
  privacyRequestDueSoonSeconds: 3 * 24 * 60 * 60,
} as const;

/** How often the collector reads the queues (D-BOF6: about two minutes from receipt to Slack). */
export const OPERATIONS_COLLECTOR_INTERVAL_MS = 60_000;
