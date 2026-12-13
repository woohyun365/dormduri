import { renderHook } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { useRedirectIfAuthenticated } from '../useRedirectIfAuthenticated';
import { useAuthSession } from '../useAuthSession';

const mockReplace = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace }),
}));

vi.mock('../useAuthSession', () => ({
  useAuthSession: vi.fn(),
}));

const mockUseAuthSession = vi.mocked(useAuthSession);

function sessionIs(session: Partial<ReturnType<typeof useAuthSession>>) {
  const cancel = vi.fn();
  mockUseAuthSession.mockReturnValue({
    user: null,
    isLoading: false,
    status: 'unauthenticated',
    code: undefined,
    retry: vi.fn(),
    cancel,
    ...session,
  });
  return cancel;
}

describe('useRedirectIfAuthenticated', () => {
  afterEach(() => {
    mockReplace.mockClear();
    mockUseAuthSession.mockReset();
  });

  it('sends a signed-in member to the arrival screen', () => {
    sessionIs({
      status: 'authenticated',
      user: {
        id: '1',
        email: 'tester@kangwon.ac.kr',
        nickname: 'tester',
        gender: 'M',
        campus: 'CHUNCHEON',
      },
    });

    renderHook(() => useRedirectIfAuthenticated());

    expect(mockReplace).toHaveBeenCalledWith(AUTH_ARRIVAL_PATH);
  });

  it.each([
    ['while the check runs', { status: 'loading', isLoading: true }],
    ['when signed out', { status: 'unauthenticated' }],
    [
      'when the state could not be confirmed',
      { status: 'unavailable', code: 'AUTH_SESSION_UNAVAILABLE' },
    ],
  ] as const)('stays on the page %s', (_name, session) => {
    const cancel = sessionIs(session);

    const { result } = renderHook(() => useRedirectIfAuthenticated());

    expect(result.current).toEqual({ sessionStatus: session.status, cancelSessionCheck: cancel });
    expect(mockReplace).not.toHaveBeenCalled();
  });
});
