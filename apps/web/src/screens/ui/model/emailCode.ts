import type { FocusRequest } from './focusRequest';

// The email code step signup, password reset, the email finding, the recovery address and the account's password change
// share: ask for a code, wait out the resend limit, enter it.

/**
 * The seconds before another code can be asked for, the production cooldown of the API (apps/api auth.config). When
 * the service refuses sooner, its own Retry-After replaces this count.
 */
export const CODE_RESEND_WAIT_SECONDS = 30;

export const EMAIL_CODE_LENGTH = 6;

/** What is typed in the code field, kept to the digits a code has. */
export function normalizeEmailCode(value: string): string {
  return value.replace(/\D/g, '').slice(0, EMAIL_CODE_LENGTH);
}

/** `request`: the address is being typed. `code`: a code was asked for and the address is a value. */
export type EmailCodePhase = 'request' | 'code';

/**
 * The words over the step's button: what went wrong, or a wait the service asked for. That a new code was asked for is told over
 * the page (done/DoneWatch.tsx).
 * `request-not-invited`: signup during the beta takes only the school addresses the operator invited (AU-R158), and
 * the service refused this one without a mail.
 */
export type EmailCodeNotice =
  | 'request-network'
  | 'request-server'
  | 'request-wait'
  | 'request-not-invited'
  | 'verify-network'
  | 'verify-server'
  | 'verify-wait'
  | 'attempts-exhausted';

export type EmailCodeFocusTarget = 'email' | 'code' | 'notice';

export interface EmailCodeState {
  readonly phase: EmailCodePhase;
  readonly emailError: string;
  /** The address the last code was asked for. */
  readonly requestedEmail: string;
  readonly code: string;
  readonly codeError: string;
  readonly codeSecondsLeft: number;
  /** The code's time ran out: only a new code helps. */
  readonly expired: boolean;
  /** Too many wrong tries on this code: only a new code helps. */
  readonly exhausted: boolean;
  readonly requesting: boolean;
  readonly verifying: boolean;
  /** The seconds before the shown address can ask for a code again (0: now). */
  readonly requestWaitSeconds: number;
  /** The seconds before a code can be checked again (0: now). */
  readonly verifyWaitSeconds: number;
  readonly notice: EmailCodeNotice | null;
  readonly focus: FocusRequest<EmailCodeFocusTarget> | null;
}

export const initialEmailCodeState: EmailCodeState = {
  phase: 'request',
  emailError: '',
  requestedEmail: '',
  code: '',
  codeError: '',
  codeSecondsLeft: 0,
  expired: false,
  exhausted: false,
  requesting: false,
  verifying: false,
  requestWaitSeconds: 0,
  verifyWaitSeconds: 0,
  notice: null,
  focus: null,
};
