/** Where the withdrawal of the member stands: an operator ran it and it waits, or the account is gone. */
export type WithdrawalRun = 'NONE' | 'WAITING' | 'DONE';

export interface WithdrawalRequestFacts {
  /** The member asks for it now: an open request, or an email from the address of the account. */
  readonly asked: boolean;
  /** The request was written to after the one who acts read it. */
  readonly movedSinceRead: boolean;
  /** A run that was skipped is `NONE`: nothing waits, so it can be run again or taken back. */
  readonly run: WithdrawalRun;
}

export type WithdrawalRequestVerdict = 'ALLOWED' | 'ALREADY_RUN' | 'NOT_ASKED' | 'MOVED';

/**
 * Whether an operator may run the withdrawal and whether the member may take the request back. It is one question with one
 * answer for both, so of the two only the first goes through (docs/policies/incident-enforcement.md IE-R8).
 */
export function judgeWithdrawalRequest({
  asked,
  movedSinceRead,
  run,
}: WithdrawalRequestFacts): WithdrawalRequestVerdict {
  if (run !== 'NONE') return 'ALREADY_RUN';
  if (!asked) return 'NOT_ASKED';
  return movedSinceRead ? 'MOVED' : 'ALLOWED';
}
