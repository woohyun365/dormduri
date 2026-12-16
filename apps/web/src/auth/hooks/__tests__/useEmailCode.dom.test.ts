import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VerifyCodeResponse } from '@repo/account-contract';
import type { AuthCodeRequestResult } from '@/auth/api/auth-api.types';
import { CODE_RESEND_WAIT_SECONDS } from '@/screens/ui/model/emailCode';
import { emailCodeCopy } from '@/screens/ui/model/emailCodeCopy';
import { useEmailCode } from '../useEmailCode';

const EMAIL = 'student@kangwon.ac.kr';
const OTHER_EMAIL = 'other@kangwon.ac.kr';
const LIFETIME_SECONDS = 600;

const request = vi.fn<(email: string) => Promise<AuthCodeRequestResult>>();
const verify = vi.fn<(email: string, code: string) => Promise<VerifyCodeResponse>>();
const onVerified = vi.fn();

function renderEmailCode(email = EMAIL) {
  return renderHook(
    (props: { email: string }) =>
      useEmailCode({
        email: props.email,
        lifetimeSeconds: LIFETIME_SECONDS,
        request,
        verify,
        onVerified,
      }),
    { initialProps: { email } },
  );
}

type Hook = ReturnType<typeof renderEmailCode>['result'];
const run = (step: () => void) => act(async () => step());
const seconds = (count: number) => act(() => void vi.advanceTimersByTime(count * 1000));

async function askForCode(hook: Hook) {
  await run(() => hook.current.requestCode());
  expect(hook.current.state.phase).toBe('code');
}

/** A promise answered by the test, for an answer that comes late. */
function later<T>() {
  let answer!: (value: T) => void;
  const promise = new Promise<T>((resolve) => (answer = resolve));
  return { promise, answer };
}

describe('useEmailCode', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    request.mockResolvedValue({ success: true });
    verify.mockResolvedValue({ success: true });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('asking for a code', () => {
    it.each(['', 'student@gmail.com'])(
      'asks nothing for %j and names the reason',
      async (email) => {
        const { result } = renderEmailCode(email);
        await run(() => result.current.requestCode());

        expect(request).not.toHaveBeenCalled();
        expect(result.current.state).toMatchObject({
          phase: 'request',
          emailError: expect.stringMatching(/\S/),
          focus: { target: 'email' },
        });
      },
    );

    it('shows the code field with its time and the resend wait as soon as the service answers', async () => {
      const { result } = renderEmailCode(` ${EMAIL} `);
      await askForCode(result);

      expect(request).toHaveBeenCalledWith(EMAIL);
      expect(result.current.state).toMatchObject({
        requestedEmail: EMAIL,
        codeSecondsLeft: LIFETIME_SECONDS,
        requestWaitSeconds: CODE_RESEND_WAIT_SECONDS,
        notice: null,
        focus: { target: 'code' },
      });
    });

    it('clears the typed code after another one was asked for, and keeps it when that fails', async () => {
      const { result } = renderEmailCode();
      await askForCode(result);
      seconds(CODE_RESEND_WAIT_SECONDS);
      await run(() => result.current.changeCode('123456'));

      request.mockResolvedValueOnce({ success: false, error: 'refused' });
      await run(() => result.current.requestCode());
      expect(result.current.state).toMatchObject({ code: '123456', notice: 'request-server' });

      await run(() => result.current.requestCode());
      expect(result.current.state).toMatchObject({
        code: '',
        notice: 'requested-again',
        codeSecondsLeft: LIFETIME_SECONDS,
      });
    });

    it('waits as long as the service says, for that address alone, and lets the notice go then', async () => {
      request.mockResolvedValueOnce({ success: false, retryAfterSeconds: 90 });
      const { result, rerender } = renderEmailCode();
      await run(() => result.current.requestCode());
      expect(result.current.state).toMatchObject({
        phase: 'request',
        requestWaitSeconds: 90,
        notice: 'request-wait',
        focus: { target: 'notice' },
      });
      await run(() => result.current.requestCode());
      expect(request).toHaveBeenCalledTimes(1);

      rerender({ email: OTHER_EMAIL });
      expect(result.current.state).toMatchObject({ requestWaitSeconds: 0, notice: null });

      rerender({ email: EMAIL });
      seconds(90);
      expect(result.current.state).toMatchObject({ requestWaitSeconds: 0, notice: null });
    });

    it('tells a request that did not reach the service from one it refused', async () => {
      request.mockRejectedValueOnce(new TypeError('offline'));
      const { result } = renderEmailCode();
      await run(() => result.current.requestCode());

      expect(result.current.state).toMatchObject({
        requesting: false,
        notice: 'request-network',
        focus: { target: 'notice' },
      });
    });

    it('says the beta takes only invited addresses when the allowlist refused this one, at the address', async () => {
      request.mockResolvedValueOnce({ success: false, notInvited: true });
      const { result } = renderEmailCode();
      await run(() => result.current.requestCode());

      expect(result.current.state).toMatchObject({
        phase: 'request',
        requesting: false,
        requestWaitSeconds: 0,
        notice: 'request-not-invited',
        focus: { target: 'notice' },
      });
      expect(emailCodeCopy.notice['request-not-invited'].title).toBe(
        '베타 기간에는 초대받은 계정만 가입할 수 있어요',
      );

      // Another address may be invited: typing it lets the notice go.
      act(() => result.current.editEmail());
      expect(result.current.state.notice).toBeNull();
    });

    it('drops an answer that comes after the member went back to the address', async () => {
      const { result } = renderEmailCode();
      await askForCode(result);
      seconds(CODE_RESEND_WAIT_SECONDS);
      const late = later<AuthCodeRequestResult>();
      request.mockReturnValueOnce(late.promise);
      await run(() => result.current.requestCode());
      await run(() => result.current.reenterEmail());
      await run(() => late.answer({ success: true }));

      expect(result.current.state).toMatchObject({
        phase: 'request',
        requesting: false,
        focus: { target: 'email' },
      });
    });
  });

  describe('checking a code', () => {
    it.each([
      ['', emailCodeCopy.codeRequired],
      ['123', emailCodeCopy.codeTooShort],
    ])('checks nothing for the code %j', async (code, reason) => {
      const { result } = renderEmailCode();
      await askForCode(result);
      await run(() => result.current.changeCode(code));
      await run(() => result.current.verifyCode());

      expect(verify).not.toHaveBeenCalled();
      expect(result.current.state).toMatchObject({ codeError: reason, focus: { target: 'code' } });
    });

    it('goes on at once with the address the code was asked for', async () => {
      const { result, rerender } = renderEmailCode();
      await askForCode(result);
      rerender({ email: OTHER_EMAIL });
      await run(() => result.current.changeCode('123 456'));
      await run(() => result.current.verifyCode());

      expect(verify).toHaveBeenCalledWith(EMAIL, '123456');
      expect(onVerified).toHaveBeenCalledExactlyOnceWith(EMAIL);
    });

    it('waits while another code is being asked for', async () => {
      const { result } = renderEmailCode();
      await askForCode(result);
      await run(() => result.current.changeCode('123456'));
      seconds(CODE_RESEND_WAIT_SECONDS);
      const late = later<AuthCodeRequestResult>();
      request.mockReturnValueOnce(late.promise);
      await run(() => result.current.requestCode());
      await run(() => result.current.verifyCode());
      expect(verify).not.toHaveBeenCalled();

      await run(() => late.answer({ success: true }));
      await run(() => result.current.changeCode('654321'));
      await run(() => result.current.verifyCode());
      expect(verify).toHaveBeenCalledExactlyOnceWith(EMAIL, '654321');
    });

    it('checks no code whose time ran out until another one comes', async () => {
      const { result } = renderEmailCode();
      await askForCode(result);
      await run(() => result.current.changeCode('123456'));
      seconds(LIFETIME_SECONDS);
      expect(result.current.state.expired).toBe(true);
      await run(() => result.current.verifyCode());
      expect(verify).not.toHaveBeenCalled();

      await run(() => result.current.requestCode());
      expect(result.current.state.expired).toBe(false);
    });

    it('holds the check for the wait the service asks for, keeping the code', async () => {
      verify.mockResolvedValueOnce({ success: false, retryAfterSeconds: 5 });
      const { result } = renderEmailCode();
      await askForCode(result);
      await run(() => result.current.changeCode('123456'));
      await run(() => result.current.verifyCode());
      expect(result.current.state).toMatchObject({
        code: '123456',
        verifyWaitSeconds: 5,
        notice: 'verify-wait',
      });
      await run(() => result.current.verifyCode());
      expect(verify).toHaveBeenCalledTimes(1);

      seconds(5);
      expect(result.current.state.notice).toBeNull();
      await run(() => result.current.verifyCode());
      expect(onVerified).toHaveBeenCalledTimes(1);
    });

    it('keeps the code after a check that did not go through', async () => {
      verify.mockRejectedValueOnce(new TypeError('offline'));
      const { result } = renderEmailCode();
      await askForCode(result);
      await run(() => result.current.changeCode('123456'));
      await run(() => result.current.verifyCode());

      expect(result.current.state).toMatchObject({ code: '123456', notice: 'verify-network' });
    });

    it('does not go on for an address the member left while its code was checked', async () => {
      const late = later<VerifyCodeResponse>();
      verify.mockReturnValueOnce(late.promise);
      const { result } = renderEmailCode();
      await askForCode(result);
      await run(() => result.current.changeCode('123456'));
      await run(() => result.current.verifyCode());
      await run(() => result.current.reenterEmail());
      await run(() => late.answer({ success: true }));

      expect(onVerified).not.toHaveBeenCalled();
    });

    it('does not go on once the step is closed', async () => {
      const late = later<VerifyCodeResponse>();
      verify.mockReturnValueOnce(late.promise);
      const { result, unmount } = renderEmailCode();
      await askForCode(result);
      await run(() => result.current.changeCode('123456'));
      await run(() => result.current.verifyCode());
      unmount();
      await run(() => late.answer({ success: true }));

      expect(onVerified).not.toHaveBeenCalled();
    });
  });

  it('opens with the reason an address was refused at the submit', () => {
    const { result } = renderHook(() =>
      useEmailCode({
        email: EMAIL,
        refusedEmail: 'refused',
        lifetimeSeconds: LIFETIME_SECONDS,
        request,
        verify,
        onVerified,
      }),
    );
    expect(result.current.state).toMatchObject({
      emailError: 'refused',
      focus: { target: 'email' },
    });
  });
});
