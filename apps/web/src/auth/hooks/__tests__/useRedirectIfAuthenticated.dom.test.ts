import { renderHook } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { AUTH_ARRIVAL_PATH, RECONSENT_PATH, RESTRICTED_PATH } from '@/screens/auth';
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
    reconsentRequired: false,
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

  // AU-R156: a signed-in member whose session waits for reconsent goes to the reconsent screen instead.
  it('sends a signed-in member who owes reconsent to the reconsent screen', () => {
    sessionIs({
      status: 'authenticated',
      reconsentRequired: true,
      user: {
        id: '1',
        email: 'tester@kangwon.ac.kr',
        nickname: 'tester',
        gender: 'M',
        campus: 'CHUNCHEON',
      },
    });

    renderHook(() => useRedirectIfAuthenticated());

    expect(mockReplace).toHaveBeenCalledWith(RECONSENT_PATH);
  });

  // AU-R164: and a suspended or banned member to the restriction's page, whether or not they owe reconsent.
  it('sends a restricted member to the restriction', () => {
    sessionIs({
      status: 'authenticated',
      reconsentRequired: true,
      restriction: { status: 'BANNED' },
    });

    renderHook(() => useRedirectIfAuthenticated());

    expect(mockReplace).toHaveBeenCalledExactlyOnceWith(RESTRICTED_PATH);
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
