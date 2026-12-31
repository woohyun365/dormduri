import type { BrowserSessionResolution } from '@repo/account-contract';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { authApi } from '@/auth/api/client';

const mockReplace = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: mockReplace }) }));
const mockResolveSession = vi.hoisted(() => vi.fn<(typeof authApi)['resolveSession']>());
vi.mock('@/auth/api/client', () => ({ authApi: { resolveSession: mockResolveSession } }));

const user = {
  id: 'user-1',
  email: 'user@kangwon.ac.kr',
  nickname: '테스터',
  gender: 'F',
  campus: 'CHUNCHEON',
} as const;
const authenticated = { status: 'authenticated', user } as const;

/** A full load of `path`, whose server saw the mark or not, before the session check answers. */
async function opened(path: string, marked: boolean) {
  vi.resetModules();
  const { RestrictedMarkProvider } = await import('../restrictedMark');
  const { useAuthSession, useRestrictedBar, useSignedInPage } = await import('..');
  let answer: (resolution: BrowserSessionResolution) => void = () => undefined;
  mockResolveSession.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  const wrapper = ({ children }: { children: ReactNode }) => (
    <RestrictedMarkProvider marked={marked}>{children}</RestrictedMarkProvider>
  );
  const page = () =>
    renderHook(
      () => {
        const session = useAuthSession();
        const { view, signedIn } = useSignedInPage(session, { path });
        return { restricted: useRestrictedBar(session) !== undefined, view, signedIn };
      },
      { wrapper },
    );
  return {
    ...page(),
    answer: (value: BrowserSessionResolution) => act(async () => answer(value)),
    page,
  };
}

// AU-R164: the mark picks the frame of the first draw and nothing else. Only the check's answer opens a page or sends
// its member away.
describe('a page opened with the restricted mark', () => {
  beforeEach(() => mockReplace.mockReset());

  it('starts in the frame of a suspended member where they may be, and reads nothing yet', async () => {
    const { result } = await opened('/support/inquiries', true);
    expect(result.current).toEqual({ restricted: true, view: 'screen', signedIn: false });
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('turns into the usual page once the check says the account is not suspended, here and on the next page', async () => {
    const { result, answer, page, unmount } = await opened('/support/inquiries', true);
    await answer(authenticated);
    await waitFor(() =>
      expect(result.current).toEqual({ restricted: false, view: 'screen', signedIn: true }),
    );
    expect(mockReplace).not.toHaveBeenCalled();
    unmount();
    expect(page().result.current).toMatchObject({ restricted: false, view: 'screen' });
  });

  it('keeps the page, and sends no one away, while the check could not answer', async () => {
    const { result, answer } = await opened('/support/inquiries', true);
    await answer({ status: 'unavailable', code: 'AUTH_SESSION_UNAVAILABLE' });
    expect(result.current).toEqual({ restricted: true, view: 'screen', signedIn: false });
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('starts as the usual page without the mark', async () => {
    const { result } = await opened('/support/inquiries', false);
    expect(result.current).toEqual({ restricted: false, view: 'screen', signedIn: false });
  });
});
