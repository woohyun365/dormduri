import type { BrowserSessionResolution } from '@repo/account-contract';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authApi } from '@/auth/api/client';
import { useAuthSession } from '../useAuthSession';

vi.mock('@/auth/api/client', () => ({ authApi: { resolveSession: vi.fn() } }));
const mockResolveSession = vi.mocked(authApi.resolveSession);

const user = {
  id: 'user-1',
  email: 'user@kangwon.ac.kr',
  nickname: '테스터',
  gender: 'F',
  campus: 'CHUNCHEON',
} as const;
const banned = { status: 'BANNED' } as const;
const restricted = { status: 'authenticated', user, restriction: banned } as const;
const unanswered = () => new Promise<BrowserSessionResolution>(() => undefined);

/** One page opened and left again, whose check answered. */
async function visited(answer: BrowserSessionResolution) {
  mockResolveSession.mockResolvedValueOnce(answer);
  const { result, unmount } = renderHook(() => useAuthSession());
  await waitFor(() => expect(result.current.isLoading).toBe(false));
  unmount();
}
/** The next page of the tab, before its own check answers. */
function nextPage() {
  mockResolveSession.mockImplementationOnce(unanswered);
  return renderHook(() => useAuthSession());
}

// AU-R164: a suspended or banned member's next page draws their frame from the last answer while its own check runs, and
// only the running check's answer sends anyone anywhere.
describe('useAuthSession of a restricted member', () => {
  beforeEach(async () => {
    mockResolveSession.mockReset();
    await visited({ status: 'unauthenticated' });
  });

  it('says the restriction once the check answers, and what the last check said until then', async () => {
    let answer: (value: BrowserSessionResolution) => void = () => undefined;
    mockResolveSession.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const first = renderHook(() => useAuthSession());
    await act(async () => undefined);
    expect(first.result.current.lastRestriction).toBeUndefined();
    await act(async () => answer(restricted));
    expect(first.result.current.restriction).toEqual(banned);
    first.unmount();

    const { result } = nextPage();
    expect(result.current).toMatchObject({ status: 'loading', lastRestriction: banned });
    expect(result.current.restriction).toBeUndefined();
  });

  it.each([
    ['is not restricted any more', { status: 'authenticated', user }],
    ['is logged out', { status: 'unauthenticated' }],
  ] as const)('forgets it once the member %s', async (_name, answer) => {
    await visited(restricted);
    await visited(answer);
    expect(nextPage().result.current.lastRestriction).toBeUndefined();
  });

  it.each([
    ['did not reach the service', () => Promise.reject(new Error('offline'))],
    [
      'the service could not answer',
      () => Promise.resolve({ status: 'unavailable', code: 'AUTH_SESSION_UNAVAILABLE' } as const),
    ],
  ])('keeps it over a check that %s', async (_name, check) => {
    await visited(restricted);
    mockResolveSession.mockImplementationOnce(check);
    const { result, unmount } = renderHook(() => useAuthSession());
    await waitFor(() => expect(mockResolveSession).toHaveBeenCalledTimes(3));
    await act(async () => undefined);
    expect(result.current).toMatchObject({ status: 'loading', lastRestriction: banned });
    unmount();
    expect(nextPage().result.current.lastRestriction).toEqual(banned);
  });

  it('gives only the confirmed restriction once this check answered', async () => {
    await visited(restricted);
    mockResolveSession.mockResolvedValueOnce({ status: 'authenticated', user });
    const { result } = renderHook(() => useAuthSession());
    await waitFor(() => expect(result.current.status).toBe('authenticated'));
    expect(result.current.lastRestriction).toBeUndefined();
    expect(result.current.restriction).toBeUndefined();
  });

  // The check is cut before a login or a logout, after which the tab may be another member's.
  it('is not carried to the page after a login or a logout', async () => {
    await visited(restricted);
    const { result, unmount } = nextPage();
    act(() => result.current.cancel());
    expect(result.current.lastRestriction).toEqual(banned);
    unmount();
    expect(nextPage().result.current.lastRestriction).toBeUndefined();
  });
});
