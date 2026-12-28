import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authApi } from '@/auth/api/client';
import { useAuthSession } from '../useAuthSession';

vi.mock('@/auth/api/client', () => ({
  authApi: {
    resolveSession: vi.fn(),
  },
}));

const mockResolveSession = vi.mocked(authApi.resolveSession);

const sessionUser = {
  id: 'user-1',
  email: 'user@kangwon.ac.kr',
  nickname: '테스터',
  gender: 'F',
  campus: 'CHUNCHEON',
} as const;

describe('useAuthSession', () => {
  beforeEach(() => {
    mockResolveSession.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('authenticated session이면 account identity만 반환한다', async () => {
    mockResolveSession.mockResolvedValue({ status: 'authenticated', user: sessionUser });

    const { result } = renderHook(() => useAuthSession());

    expect(result.current.isLoading).toBe(true);

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.user).toEqual(sessionUser);
    expect(result.current.status).toBe('authenticated');
    expect(result.current.user).not.toHaveProperty('lifestyle');
    expect(result.current.user).not.toHaveProperty('dormitoryId');
    expect(result.current.user).not.toHaveProperty('intro');
  });

  it('unauthenticated session이면 null로 수렴한다', async () => {
    mockResolveSession.mockResolvedValue({ status: 'unauthenticated' });

    const { result } = renderHook(() => useAuthSession());

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.user).toBeNull();
    expect(result.current.status).toBe('unauthenticated');
  });

  it('답을 받지 못한 확인은 알리지 않고, 답할 때까지 뒤에서 다시 한다', async () => {
    vi.useFakeTimers();
    mockResolveSession
      .mockRejectedValueOnce(new Error('raw upstream stack'))
      .mockResolvedValueOnce({ status: 'unavailable', code: 'AUTH_SESSION_UNAVAILABLE' })
      .mockResolvedValueOnce({ status: 'authenticated', user: sessionUser });

    const { result } = renderHook(() => useAuthSession());
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(mockResolveSession).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({ user: null, status: 'loading', isLoading: true });
    expect(JSON.stringify(result.current)).not.toContain('raw upstream stack');

    await act(() => vi.advanceTimersByTimeAsync(3_000));
    expect(mockResolveSession).toHaveBeenCalledTimes(3);
    expect(result.current).toMatchObject({ user: sessionUser, status: 'authenticated' });
  });

  it('오래 답이 없어도 로그아웃 상태로 보지 않는다', async () => {
    vi.useFakeTimers();
    mockResolveSession.mockImplementation(() => new Promise(() => undefined));

    const { result } = renderHook(() => useAuthSession());
    await act(() => vi.advanceTimersByTimeAsync(300_000));

    expect(result.current).toMatchObject({ user: null, status: 'loading' });
  });

  it('화면을 닫아도 보낸 확인은 끊지 않고, 다음 화면이 그 답을 듣는다', async () => {
    let answer: (value: { status: 'authenticated'; user: typeof sessionUser }) => void = () =>
      undefined;
    let capturedSignal: AbortSignal | undefined;
    mockResolveSession.mockImplementation((signal) => {
      capturedSignal = signal;
      return new Promise((resolve) => {
        answer = resolve;
      });
    });

    const first = renderHook(() => useAuthSession());
    await act(async () => undefined);
    first.unmount();
    expect(capturedSignal?.aborted).toBe(false);

    const { result } = renderHook(() => useAuthSession());
    await act(async () => answer({ status: 'authenticated', user: sessionUser }));
    expect(result.current.status).toBe('authenticated');
    expect(mockResolveSession).toHaveBeenCalledTimes(1);
  });

  it('resume은 cancel이 답을 듣기 전에 끊은 확인만 다시 한다', async () => {
    mockResolveSession
      .mockImplementationOnce(() => new Promise(() => undefined))
      .mockResolvedValue({ status: 'authenticated', user: sessionUser });

    const { result } = renderHook(() => useAuthSession());
    await act(async () => undefined);
    act(() => result.current.cancel());
    act(() => result.current.resume());
    await waitFor(() => expect(result.current.status).toBe('authenticated'));
    expect(mockResolveSession).toHaveBeenCalledTimes(2);

    act(() => result.current.cancel());
    act(() => result.current.resume());
    await act(async () => undefined);
    expect(result.current.status).toBe('authenticated');
    expect(mockResolveSession).toHaveBeenCalledTimes(2);
  });

  it('cancel은 진행 중인 확인을 끊고 늦은 응답으로 상태를 바꾸지 않는다', async () => {
    let capturedSignal: AbortSignal | undefined;
    let answer: (value: { status: 'authenticated'; user: typeof sessionUser }) => void = () =>
      undefined;
    mockResolveSession.mockImplementation((signal) => {
      capturedSignal = signal;
      return new Promise((resolve) => {
        answer = resolve;
      });
    });

    const { result } = renderHook(() => useAuthSession());
    act(() => result.current.cancel());
    expect(capturedSignal?.aborted).toBe(true);

    await act(async () => {
      answer({ status: 'authenticated', user: sessionUser });
    });
    expect(result.current.status).toBe('loading');
    expect(result.current.user).toBeNull();
  });
});
