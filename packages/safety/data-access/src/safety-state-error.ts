/**
 * - `REPORT_NOT_FOUND`: no report has this id.
 * - `REPORT_STATE_CHANGED`: the report has left the state this step starts from; another operator was first.
 * - `PARTICIPATION_NOT_OPEN`: the season of the reported participation has ended, so a content restriction reaches nothing.
 * - `TEXT_NOT_HIDEABLE`: there is no text to hide, or a measure hides it already.
 */
export type SafetyStateErrorCode =
  'REPORT_NOT_FOUND' | 'REPORT_STATE_CHANGED' | 'PARTICIPATION_NOT_OPEN' | 'TEXT_NOT_HIDEABLE';

/** The state refuses the write. The caller's transaction must roll back, its audit row included. */
export class SafetyStateError extends Error {
  constructor(readonly code: SafetyStateErrorCode) {
    super(`safety write refused: ${code}`);
    this.name = 'SafetyStateError';
  }
}
