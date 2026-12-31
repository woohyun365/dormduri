'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AUTH_VERIFICATION_CODE_MAX_ATTEMPTS,
  validateKnuEmailFormat,
} from '@repo/account-contract';
import type { AuthCodeRequestResult, EmailCodeCheckResult } from '@/auth/api/auth-api.types';
import {
  CODE_RESEND_WAIT_SECONDS,
  EMAIL_CODE_LENGTH,
  emailCodeCopy,
  initialEmailCodeState,
  normalizeEmailCode,
  type EmailCodeFocusTarget,
  type EmailCodeState,
} from '@/screens/auth';
import { sayDone } from '@/done/doneNotice';
import { useAuthCountdown } from './useAuthCountdown';
import { useFocusRequests } from './useFocusRequests';

export interface UseEmailCodeInput<Answer = never> {
  /** The address typed in the first field, or the shown form of the account's own address; the caller keeps it. */
  email: string;
  /**
   * What is wrong with the address before a code is asked for ('' when nothing is). The school-email format by
   * default; the account's own address (the password change) is not checked here, as the service reads it from the
   * session.
   */
  checkAddress?: (address: string) => string;
  /** Why the service refused this address when the form was sent, for a step the member is sent back to. */
  refusedEmail?: string;
  /** How long a code can be used (the account contract's lifetime for this purpose). */
  lifetimeSeconds: number;
  request: (email: string) => Promise<AuthCodeRequestResult>;
  verify: (email: string, code: string) => Promise<EmailCodeCheckResult<Answer>>;
  /**
   * Checks the code when its last digit is typed, once for a code filled in, and empties the field when the code was
   * wrong (the auth screens' six boxes, Owner 2026-12-29). The button still checks what stands after another failure.
   */
  verifyWhenFull?: boolean;
  /** The code was right: the address, and what the check answered when it gives more than the proof. */
  onVerified: (email: string, answer?: Answer) => void;
}

// What the hook keeps itself; the rest of EmailCodeState is read from the clocks.
type Kept = Omit<
  EmailCodeState,
  'codeSecondsLeft' | 'expired' | 'requestWaitSeconds' | 'verifyWaitSeconds' | 'focus'
>;

/**
 * The email code step of signup, password reset, the email finding, the recovery address and the account's password
 * change: asks for a code, counts its time and the wait before another one, and checks it. An answer that comes after
 * the member went back to the address, or after the step closed, is dropped: it belongs to an address the screen no
 * longer shows.
 */
export function useEmailCode<Answer = never>({
  email,
  refusedEmail = '',
  checkAddress = validateKnuEmailFormat,
  lifetimeSeconds,
  request,
  verify,
  verifyWhenFull = false,
  onVerified,
}: UseEmailCodeInput<Answer>) {
  const [kept, setKept] = useState<Kept>(() => ({
    ...initialEmailCodeState,
    emailError: refusedEmail,
  }));
  const { focus, askFocus } = useFocusRequests<EmailCodeFocusTarget>(refusedEmail ? 'email' : null);
  const codeLife = useAuthCountdown(lifetimeSeconds);
  const requestWait = useAuthCountdown(CODE_RESEND_WAIT_SECONDS);
  const verifyWait = useAuthCountdown();
  // The wait is the address's own: another address can ask at once.
  const [waitingEmail, setWaitingEmail] = useState('');
  const turnRef = useRef(0);
  const wrongTriesRef = useRef(0);

  const nextTurn = useCallback(() => {
    turnRef.current += 1;
    return turnRef.current;
  }, []);
  useEffect(() => () => void nextTurn(), [nextTurn]);

  const address = kept.phase === 'code' ? kept.requestedEmail : email.trim();
  const requestWaitSeconds = waitingEmail === address ? requestWait.countdown : 0;
  const verifyWaitSeconds = verifyWait.countdown;
  const expired = kept.phase === 'code' && !kept.exhausted && !codeLife.isActive;
  const waitIsOver =
    (kept.notice === 'request-wait' && requestWaitSeconds === 0) ||
    (kept.notice === 'verify-wait' && verifyWaitSeconds === 0);

  const state: EmailCodeState = {
    ...kept,
    notice: waitIsOver ? null : kept.notice,
    codeSecondsLeft: kept.phase === 'code' ? codeLife.countdown : 0,
    expired,
    requestWaitSeconds,
    verifyWaitSeconds,
    focus,
  };

  const change = (patch: Partial<Kept>, target?: EmailCodeFocusTarget) => {
    setKept((current) => ({ ...current, ...patch }));
    if (target) askFocus(target);
  };

  /** Back to the start, dropping the code and any answer still on its way; the resend wait of the address stays. */
  const reset = () => {
    nextTurn();
    wrongTriesRef.current = 0;
    codeLife.stop();
    verifyWait.stop();
    setKept(initialEmailCodeState);
  };

  /** The service refused the address itself: back to typing it, with the reason at the field. */
  const refuseAddress = (emailError: string) => {
    reset();
    change({ emailError }, 'email');
  };

  const requestCode = async () => {
    if (kept.requesting || kept.verifying || requestWaitSeconds > 0) return;
    const formatError = checkAddress(address);
    if (formatError) {
      change({ emailError: formatError, notice: null }, 'email');
      return;
    }
    const again = kept.phase === 'code';
    const turn = nextTurn();
    change({ requesting: true, emailError: '', notice: null });
    try {
      const result = await request(address);
      if (turn !== turnRef.current) return;
      if (result.success) {
        wrongTriesRef.current = 0;
        codeLife.start();
        verifyWait.stop();
        requestWait.start();
        setWaitingEmail(address);
        change(
          {
            phase: 'code',
            requestedEmail: address,
            requesting: false,
            code: '',
            codeError: '',
            exhausted: false,
            notice: null,
          },
          'code',
        );
        if (again) sayDone(emailCodeCopy.requestedAgain);
      } else if (result.emailError) {
        refuseAddress(result.emailError);
      } else if (result.notInvited) {
        change({ requesting: false, notice: 'request-not-invited' }, 'notice');
      } else if (result.retryAfterSeconds) {
        requestWait.start(Math.ceil(result.retryAfterSeconds));
        setWaitingEmail(address);
        change({ requesting: false, notice: 'request-wait' }, 'notice');
      } else {
        change({ requesting: false, notice: 'request-server' }, 'notice');
      }
    } catch {
      if (turn !== turnRef.current) return;
      change({ requesting: false, notice: 'request-network' }, 'notice');
    }
  };

  const verifyCode = async (typed = kept.code) => {
    if (kept.requesting || kept.verifying || kept.exhausted || verifyWaitSeconds > 0) return;
    if (expired) {
      askFocus('code');
      return;
    }
    if (typed.length < EMAIL_CODE_LENGTH) {
      change(
        { codeError: typed ? emailCodeCopy.codeTooShort : emailCodeCopy.codeRequired },
        'code',
      );
      return;
    }
    const turn = nextTurn();
    change({ verifying: true, codeError: '', notice: null });
    try {
      const result = await verify(address, typed);
      if (turn !== turnRef.current) return;
      if (result.success) {
        codeLife.stop();
        if (result.answer === undefined) onVerified(address);
        else onVerified(address, result.answer);
        return;
      }
      if (result.emailError) {
        refuseAddress(result.emailError);
        return;
      }
      const wrongCode = result.code === 'AUTH_VERIFICATION_CODE_INVALID';
      const emptied = wrongCode && verifyWhenFull ? { code: '' } : null;
      if (wrongCode) wrongTriesRef.current += 1;
      if (wrongTriesRef.current >= AUTH_VERIFICATION_CODE_MAX_ATTEMPTS) {
        codeLife.stop();
        change(
          { verifying: false, exhausted: true, notice: 'attempts-exhausted', ...emptied },
          'notice',
        );
      } else if (result.retryAfterSeconds) {
        verifyWait.start(Math.ceil(result.retryAfterSeconds));
        change({ verifying: false, notice: 'verify-wait' }, 'notice');
      } else if (wrongCode) {
        change(
          {
            verifying: false,
            codeError: emailCodeCopy.codeInvalid,
            ...emptied,
          },
          'code',
        );
      } else {
        change({ verifying: false, notice: 'verify-server' }, 'notice');
      }
    } catch {
      if (turn !== turnRef.current) return;
      change({ verifying: false, notice: 'verify-network' }, 'notice');
    }
  };

  const changeCode = (value: string) => {
    if (kept.verifying) return;
    const code = normalizeEmailCode(value);
    change({ code, codeError: '' });
    const filled = code.length === EMAIL_CODE_LENGTH && kept.code.length < EMAIL_CODE_LENGTH;
    if (verifyWhenFull && filled) void verifyCode(code);
  };

  /** Back to typing an address. */
  const reenterEmail = () => {
    reset();
    askFocus('email');
  };

  return {
    state,
    requestCode: () => void requestCode(),
    verifyCode: () => void verifyCode(),
    changeCode,
    /** Another address is being typed: what was said of the one before goes. */
    editEmail: () => change({ emailError: '', notice: null }),
    reenterEmail,
    /** Back to the start without moving the focus, for a caller that says why itself. */
    reset,
  };
}
