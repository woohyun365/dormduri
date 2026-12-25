/**
 * - `REPORT_NOT_FOUND`: no report has this id.
 * - `REPORT_STATE_CHANGED`: the report has left the state this step starts from; another operator was first.
 * - `PARTICIPATION_NOT_OPEN`: the season of the reported participation has ended, so a content restriction reaches nothing.
 * - `TEXT_NOT_HIDEABLE`: there is no text to hide, or a measure hides it already.
 * - `SANCTION_NOT_FOUND`, `CONTENT_MEASURE_NOT_FOUND`: no row has this id.
 * - `SANCTION_ALREADY_REVOKED`: an operator revoked or replaced it before.
 * - `SANCTION_NOT_REPLACEABLE`: feedback, or a sanction that ended or was revoked.
 * - `SUSPENSION_ALREADY_OVER`: counted from the start of the sanction it replaces, the new suspension has ended.
 * - `CONTENT_MEASURE_CLOSED`: the text was deleted or restored before.
 * - `WITHDRAWAL_ALREADY_REQUESTED`: a withdrawal of this member waits for the next run.
 */
export type SafetyStateErrorCode =
  | 'REPORT_NOT_FOUND'
  | 'REPORT_STATE_CHANGED'
  | 'PARTICIPATION_NOT_OPEN'
  | 'TEXT_NOT_HIDEABLE'
  | 'SANCTION_NOT_FOUND'
  | 'SANCTION_ALREADY_REVOKED'
  | 'SANCTION_NOT_REPLACEABLE'
  | 'SUSPENSION_ALREADY_OVER'
  | 'CONTENT_MEASURE_NOT_FOUND'
  | 'CONTENT_MEASURE_CLOSED'
  | 'WITHDRAWAL_ALREADY_REQUESTED';

/** The state refuses the write. The caller's transaction must roll back, its audit row included. */
export class SafetyStateError extends Error {
  constructor(readonly code: SafetyStateErrorCode) {
    super(`safety write refused: ${code}`);
    this.name = 'SafetyStateError';
  }
}
