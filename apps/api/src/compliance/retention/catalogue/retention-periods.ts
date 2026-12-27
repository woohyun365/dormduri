// Retention periods (docs/policies/data-retention.md) in one place. Disposal code and config defaults read these
// values; a period that an environment variable can override keeps its env key and takes only its default from here.
// This file imports nothing, so every module may read it (apps/api/README.md module boundaries, retention contract).

export const RETENTION_DAY_MS = 24 * 60 * 60 * 1_000;

/** One year counted as 365 days, the unit the policy already uses. */
export const ONE_YEAR_DAYS = 365;
/** Three years counted as 365 × 3 days. */
export const THREE_YEARS_DAYS = 365 * 3;

/** DR-R7: a normal withdrawal keeps its identity anchor for 5 days. */
export const WITHDRAWAL_ANCHOR_HOLD_DAYS = 5;
/**
 * A normal withdrawal hold ends this long before the 5 days: four retention sweep periods (15 minutes), so a run
 * that comes late or a short deploy still disposes within 5 days.
 */
export const WITHDRAWAL_ANCHOR_DISPOSAL_MARGIN_MS = 60 * 60 * 1_000;

/** DR-R12: expired or revoked sessions. */
export const AUTH_EXPIRED_SESSION_RETENTION_DAYS = 30;
/** DR-R11: used or expired verification codes. */
export const AUTH_VERIFICATION_CODE_RETENTION_DAYS = 7;
/** DR-R11: verification code request logs. */
export const AUTH_VERIFICATION_REQUEST_LOG_RETENTION_DAYS = 7;
/** DR-R11: login failures after the last failure. */
export const AUTH_LOGIN_ATTEMPT_RETENTION_DAYS = 30;
/** DR-R12: security events after they happened. */
export const AUTH_SECURITY_EVENT_RETENTION_DAYS = 90;

/** DR-R5: retention access logs, three years after the access. */
export const RETENTION_ACCESS_LOG_RETENTION_DAYS = THREE_YEARS_DAYS;

/** DR-R19: verification code mail rows, 90 days after delivery ended (or after expiry when it never ended). */
export const AUTH_VERIFICATION_MAIL_RETENTION_DAYS = 90;

/** Policy row #8: closed support tickets. A ticket about a personal data request has no longer period. */
export const SUPPORT_TICKET_RETENTION_DAYS = ONE_YEAR_DAYS;
/** Policy row #8: closed support tickets about a report, a block or an appeal. */
export const SUPPORT_INCIDENT_TICKET_RETENTION_DAYS = THREE_YEARS_DAYS;

/** Policy row #6 and DR-R5: reports, sanctions and content measures, three years after they were made. */
export const SAFETY_RECORD_RETENTION_DAYS = THREE_YEARS_DAYS;

/** DR-R22: chat realtime outbox, the replay window. */
export const CHAT_REALTIME_REPLAY_WINDOW_DAYS = 7;

/**
 * DR-R7: a withdrawal keeps its identity anchor for an enforcement record from this time on, the same 3 years the record
 * itself is kept (DR-R5).
 */
export function resolveEnforcementRecordWindowStart(deletedAt: Date) {
  return new Date(deletedAt.getTime() - THREE_YEARS_DAYS * RETENTION_DAY_MS);
}
