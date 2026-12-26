import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loginCopy } from '@/screens/auth/login';
import { useLoginForm } from '../useLoginForm';

const VALID_EMAIL = 'student@kangwon.ac.kr';
const VALID_PASSWORD = 'password123';

describe('useLoginForm', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('빈 필드는 field error로 막고 login을 호출하지 않는다', async () => {
    const onLogin = vi.fn();
    const { result } = renderHook(() => useLoginForm({ onLogin }));

    await act(async () => {
      result.current.handleSubmit();
    });

    expect(result.current.fieldErrors).toEqual({
      email: '이메일을 입력해 주세요.',
      password: '비밀번호를 입력해 주세요.',
    });
    expect(onLogin).not.toHaveBeenCalled();
  });

  it('성공 시 injected login을 호출하고 success target으로 이동한다', async () => {
    const onLogin = vi.fn(async () => ({ success: true }) as const);
    const onSuccess = vi.fn();
    const { result } = renderHook(() =>
      useLoginForm({ onLogin, onSuccess, redirectTarget: '/main' }),
    );

    act(() => {
      result.current.setEmail(VALID_EMAIL);
      result.current.setPassword(VALID_PASSWORD);
      result.current.setRememberMe(true);
    });
    await act(async () => {
      result.current.handleSubmit();
    });

    expect(onLogin).toHaveBeenCalledWith(VALID_EMAIL, VALID_PASSWORD, true);
    expect(onSuccess).toHaveBeenCalledWith('/main');
    expect(result.current.redirectState).toEqual({ isRedirecting: true, target: '/main' });
    expect(result.current.isSubmitDisabled).toBe(true);
  });

  // AU-R156: a session that waits for reconsent goes to the reconsent screen first, which comes back to the target.
  it('재동의 대기 session은 재동의 화면으로 보내고 그 화면이 원래 target으로 돌아오게 한다', async () => {
    const onLogin = vi.fn(async () => ({ success: true, reconsentRequired: true }) as const);
    const onSuccess = vi.fn();
    const { result } = renderHook(() =>
      useLoginForm({ onLogin, onSuccess, redirectTarget: '/main' }),
    );

    act(() => {
      result.current.setEmail(VALID_EMAIL);
      result.current.setPassword(VALID_PASSWORD);
    });
    await act(async () => {
      result.current.handleSubmit();
    });

    expect(onSuccess).toHaveBeenCalledWith('/reconsent?next=%2Fmain');
    expect(result.current.redirectState).toEqual({
      isRedirecting: true,
      target: '/reconsent?next=%2Fmain',
    });
  });

  it('pending 중 duplicate submit을 막는다', async () => {
    let resolveLogin: (value: { success: true }) => void = () => undefined;
    const onLogin = vi.fn(
      () =>
        new Promise<{ success: true }>((resolve) => {
          resolveLogin = resolve;
        }),
    );
    const { result } = renderHook(() => useLoginForm({ onLogin }));

    act(() => {
      result.current.setEmail(VALID_EMAIL);
      result.current.setPassword(VALID_PASSWORD);
    });
    await act(async () => {
      result.current.handleSubmit();
      await Promise.resolve();
    });
    expect(result.current.isSubmitting).toBe(true);
    act(() => {
      result.current.handleSubmit();
    });

    expect(onLogin).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveLogin({ success: true });
    });

    expect(result.current.redirectState.isRedirecting).toBe(true);
    expect(result.current.isSubmitDisabled).toBe(true);
  });

  it('locked response는 countdown과 disabled state를 시작한다', async () => {
    const onLogin = vi.fn(async () => ({
      success: false,
      locked: true,
      remainingSeconds: 300,
      error: '반복된 로그인 실패로 계정이 잠겼어요.',
    }));
    const { result } = renderHook(() => useLoginForm({ onLogin }));

    act(() => {
      result.current.setEmail(VALID_EMAIL);
      result.current.setPassword(VALID_PASSWORD);
    });
    await act(async () => {
      result.current.handleSubmit();
    });

    expect(result.current.uiError).toMatchObject({ status: 'locked', remainingSeconds: 300 });
    expect(result.current.isLocked).toBe(true);
    expect(result.current.isSubmitDisabled).toBe(true);
    expect(result.current.cooldownSeconds).toBe(300);
  });

  it('retryAfterSeconds response는 throttled countdown과 disabled state를 시작한다', async () => {
    const onLogin = vi.fn(async () => ({
      success: false,
      code: 'TOO_MANY_REQUESTS',
      retryAfterSeconds: 42,
      error: '너무 잦은 요청이에요. 42초 후 다시 시도해 주세요.',
    }));
    const { result } = renderHook(() => useLoginForm({ onLogin }));

    act(() => {
      result.current.setEmail(VALID_EMAIL);
      result.current.setPassword(VALID_PASSWORD);
    });
    await act(async () => {
      result.current.handleSubmit();
    });

    expect(result.current.uiError).toMatchObject({ status: 'throttled', retryAfterSeconds: 42 });
    expect(result.current.isThrottled).toBe(true);
    expect(result.current.isSubmitDisabled).toBe(true);
    expect(result.current.cooldownSeconds).toBe(42);
  });

  it('email 변경 시 locked/error state를 지운다', async () => {
    const onLogin = vi.fn(async () => ({
      success: false,
      locked: true,
      remainingSeconds: 300,
      error: '반복된 로그인 실패로 계정이 잠겼어요.',
    }));
    const { result } = renderHook(() => useLoginForm({ onLogin }));

    act(() => {
      result.current.setEmail(VALID_EMAIL);
      result.current.setPassword(VALID_PASSWORD);
    });
    await act(async () => {
      result.current.handleSubmit();
    });
    act(() => {
      result.current.setEmail('other@kangwon.ac.kr');
    });

    expect(result.current.uiError).toBeNull();
    expect(result.current.isLocked).toBe(false);
  });

  const held = {
    lock: { success: false, locked: true, remainingSeconds: 300 },
    'network limit': { success: false, code: 'TOO_MANY_REQUESTS', retryAfterSeconds: 42 },
  } as const;

  async function holdWith(response: (typeof held)[keyof typeof held]) {
    const hook = renderHook(() => useLoginForm({ onLogin: vi.fn(async () => response) }));
    act(() => {
      hook.result.current.setEmail(VALID_EMAIL);
      hook.result.current.setPassword(VALID_PASSWORD);
    });
    await act(async () => {
      hook.result.current.handleSubmit();
    });
    return hook;
  }

  it.each(Object.entries(held))(
    'a new password does not lift the %s or its message',
    async (_name, response) => {
      const { result } = await holdWith(response);

      act(() => result.current.setPassword('another-password'));

      expect(result.current.values.password).toBe('another-password');
      expect(result.current.uiError).not.toBeNull();
      expect(result.current.isSubmitDisabled).toBe(true);
    },
  );

  it('a new email lifts the account lock but not the network limit', async () => {
    const locked = await holdWith(held.lock);
    act(() => locked.result.current.setEmail('other@kangwon.ac.kr'));
    expect(locked.result.current.isSubmitDisabled).toBe(false);

    const limited = await holdWith(held['network limit']);
    act(() => limited.result.current.setEmail('other@kangwon.ac.kr'));
    expect(limited.result.current.isSubmitDisabled).toBe(true);
    expect(limited.result.current.uiError).toMatchObject({ status: 'throttled' });
  });

  it.each(Object.entries(held))(
    'the message of the %s leaves when its time ends',
    async (_name, response) => {
      const { result } = await holdWith(response);

      act(() => {
        vi.advanceTimersByTime(300_000);
      });

      expect(result.current.isSubmitDisabled).toBe(false);
      expect(result.current.uiError).toBeNull();
    },
  );

  // The whole way from the answer to the form: the ingress page, the client and the result mapping.
  it('during maintenance it shows the server sentence and lets the member try again', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('<!doctype html><title>점검 중</title>', {
            status: 503,
            headers: { 'Content-Type': 'text/html', 'Retry-After': '3600' },
          }),
      ),
    );
    const { result } = renderHook(() => useLoginForm());
    act(() => {
      result.current.setEmail(VALID_EMAIL);
      result.current.setPassword(VALID_PASSWORD);
    });

    await act(async () => {
      result.current.handleSubmit();
    });

    expect(result.current.uiError).toEqual({ status: 'server-error', message: loginCopy.server });
    expect(result.current.isSubmitDisabled).toBe(false);
  });
});
