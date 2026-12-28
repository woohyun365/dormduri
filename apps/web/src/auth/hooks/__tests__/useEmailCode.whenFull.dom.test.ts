import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VerifyCodeResponse } from '@repo/account-contract';
import { emailCodeCopy } from '@/screens/ui/model/emailCodeCopy';
import { useEmailCode } from '../useEmailCode';

const EMAIL = 'student@kangwon.ac.kr';
const CODE = '123456';

const verify = vi.fn<(email: string, code: string) => Promise<VerifyCodeResponse>>();
const onVerified = vi.fn();
const run = (step: () => void) => act(async () => step());

async function atTheCode(verifyWhenFull: boolean) {
  const { result } = renderHook(() =>
    useEmailCode({
      email: EMAIL,
      lifetimeSeconds: 600,
      request: async () => ({ success: true }),
      verify,
      verifyWhenFull,
      onVerified,
    }),
  );
  await run(() => result.current.requestCode());
  return result;
}

// The six boxes of the auth screens check the code with its last digit (Owner 2026-12-29); a try costs one of the tries a
// code has, so a code filled in is sent once.
describe('useEmailCode with verifyWhenFull', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    verify.mockResolvedValue({ success: true });
  });

  it('checks the code once, with its last digit', async () => {
    const hook = await atTheCode(true);
    for (let typed = 1; typed < CODE.length; typed += 1)
      await run(() => hook.current.changeCode(CODE.slice(0, typed)));
    expect(verify).not.toHaveBeenCalled();

    await run(() => hook.current.changeCode(CODE));
    expect(verify).toHaveBeenCalledExactlyOnceWith(EMAIL, CODE);
    expect(onVerified).toHaveBeenCalledExactlyOnceWith(EMAIL);
  });

  it('takes no digit and sends nothing more while the answer is on its way', async () => {
    verify.mockReturnValue(new Promise(() => undefined));
    const hook = await atTheCode(true);
    await run(() => hook.current.changeCode(CODE));
    await run(() => hook.current.changeCode('12345'));
    await run(() => hook.current.changeCode('654321'));
    await run(() => hook.current.verifyCode());

    expect(hook.current.state).toMatchObject({ code: CODE, verifying: true });
    expect(verify).toHaveBeenCalledTimes(1);
  });

  it('empties the field with the reason after a wrong code, for another one', async () => {
    verify.mockResolvedValueOnce({
      success: false,
      code: 'AUTH_VERIFICATION_CODE_INVALID',
      error: 'refused',
    });
    const hook = await atTheCode(true);
    await run(() => hook.current.changeCode('000000'));
    expect(hook.current.state).toMatchObject({
      code: '',
      codeError: emailCodeCopy.codeInvalid,
      focus: { target: 'code' },
    });

    await run(() => hook.current.changeCode(CODE));
    expect(verify).toHaveBeenLastCalledWith(EMAIL, CODE);
    expect(onVerified).toHaveBeenCalledTimes(1);
  });

  it('keeps the code after a check that did not get through, and leaves the next try to the button', async () => {
    verify.mockRejectedValueOnce(new TypeError('offline'));
    const hook = await atTheCode(true);
    await run(() => hook.current.changeCode(CODE));
    expect(hook.current.state).toMatchObject({ code: CODE, notice: 'verify-network' });
    expect(verify).toHaveBeenCalledTimes(1);

    await run(() => hook.current.verifyCode());
    expect(verify).toHaveBeenCalledTimes(2);
    expect(onVerified).toHaveBeenCalledTimes(1);
  });

  it('leaves the check to the button where a screen does not ask for it', async () => {
    const hook = await atTheCode(false);
    await run(() => hook.current.changeCode(CODE));
    expect(verify).not.toHaveBeenCalled();
    await run(() => hook.current.verifyCode());
    expect(verify).toHaveBeenCalledTimes(1);
  });
});
