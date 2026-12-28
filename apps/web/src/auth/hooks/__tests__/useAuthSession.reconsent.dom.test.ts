import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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

// AU-R156: the browser's session check carries the session's reconsent mark to the screens, which send a
// member who owes reconsent to the reconsent screen (useSignedInPage, useRedirectIfAuthenticated).
describe('useAuthSession reconsent mark', () => {
  beforeEach(() => {
    mockResolveSession.mockReset();
  });

  it('says a signed-in session waits for reconsent only when the session check says so', async () => {
    mockResolveSession.mockResolvedValue({
      status: 'authenticated',
      user: sessionUser,
      reconsentRequired: true,
    });

    const { result } = renderHook(() => useAuthSession());

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current).toMatchObject({ status: 'authenticated', reconsentRequired: true });
  });

  it.each([
    ['a signed-in session without the mark', { status: 'authenticated', user: sessionUser }],
    ['a signed-out session', { status: 'unauthenticated' }],
  ] as const)('owes no reconsent for %s', async (_, resolution) => {
    mockResolveSession.mockResolvedValue(resolution);

    const { result } = renderHook(() => useAuthSession());

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.reconsentRequired).toBe(false);
  });

  it('owes no reconsent while the session could not be checked', async () => {
    mockResolveSession.mockResolvedValue({
      status: 'unavailable',
      code: 'AUTH_SESSION_UNAVAILABLE',
    });

    const { result } = renderHook(() => useAuthSession());

    await act(async () => undefined);
    expect(mockResolveSession).toHaveBeenCalled();
    expect(result.current).toMatchObject({ status: 'loading', reconsentRequired: false });
  });
});
