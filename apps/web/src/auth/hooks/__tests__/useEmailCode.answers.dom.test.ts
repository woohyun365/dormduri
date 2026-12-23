import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthCodeRequestResult, EmailCodeCheckResult } from '@/auth/api/auth-api.types';
import { useEmailCode } from '../useEmailCode';

// What the email finding and the recovery address take from the code step besides the proof: the answer of a right code,
// and an address the service refuses, said at the address field.
const ADDRESS = 'roommate@example.com';

const request = vi.fn<(email: string) => Promise<AuthCodeRequestResult>>();
const verify = vi.fn<(email: string, code: string) => Promise<EmailCodeCheckResult<string>>>();
const onVerified = vi.fn<(email: string, answer?: string) => void>();

function renderCode() {
  return renderHook(() =>
    useEmailCode<string>({
      email: ADDRESS,
      checkAddress: () => '',
      lifetimeSeconds: 600,
      request,
      verify,
      onVerified,
    }),
  );
}

describe('useEmailCode answers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    request.mockResolvedValue({ success: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('gives the caller what the right code answered', async () => {
    verify.mockResolvedValue({ success: true, answer: 'member@example.com' });
    const { result } = renderCode();
    await act(async () => result.current.requestCode());
    act(() => result.current.changeCode('123456'));
    await act(async () => result.current.verifyCode());

    expect(onVerified).toHaveBeenCalledExactlyOnceWith(ADDRESS, 'member@example.com');
  });

  it('says at the address field why the service refused to send a code there', async () => {
    request.mockResolvedValue({ success: false, emailError: '쓸 수 없는 주소' });
    const { result } = renderCode();
    await act(async () => result.current.requestCode());

    expect(result.current.state).toMatchObject({
      phase: 'request',
      requesting: false,
      emailError: '쓸 수 없는 주소',
      notice: null,
      focus: { target: 'email' },
    });
  });

  it('goes back to the address with the reason when the right code is of an address that cannot be used', async () => {
    verify.mockResolvedValue({ success: false, code: 'IN_USE', emailError: '다른 계정의 주소' });
    const { result } = renderCode();
    await act(async () => result.current.requestCode());
    act(() => result.current.changeCode('123456'));
    await act(async () => result.current.verifyCode());

    expect(onVerified).not.toHaveBeenCalled();
    expect(result.current.state).toMatchObject({
      phase: 'request',
      verifying: false,
      code: '',
      emailError: '다른 계정의 주소',
      focus: { target: 'email' },
    });
  });
});
