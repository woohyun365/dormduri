import { AUTH_ACCOUNT_RESTRICTED_CODE, AUTH_RECONSENT_REQUIRED_CODE } from '@repo/account-contract';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accountApi, authApi } from '@/auth/api';
import { notificationsApi } from '@/notifications/api/notificationsApi';
import { useAuthSession } from '../useAuthSession';
import { useSignedInPage } from '../useSignedInPage';

const mockReplace = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: mockReplace }) }));

const user = {
  id: 'user-1',
  email: 'user@kangwon.ac.kr',
  nickname: '테스터',
  gender: 'F',
  campus: 'CHUNCHEON',
};
const signedIn = { status: 'authenticated', user };
const suspended = { ...signedIn, restriction: { status: 'BANNED' } };

type Reply = [status: number, body: unknown];
let sessionReplies: Reply[];
let countReply: Reply;
/** One request whose answer the test gives. */
let held: { path: string; reply: Promise<Response> } | undefined;
let checks: number;

const json = ([status, body]: Reply) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

/** The arrival page, open since before the account was suspended. */
async function openPage() {
  const view = renderHook(() => {
    const session = useAuthSession();
    return { session, page: useSignedInPage(session, { path: '/account' }) };
  });
  await waitFor(() => expect(view.result.current.session.status).not.toBe('loading'));
  expect(checks).toBe(1);
  return view;
}
/** The read every signed-in page makes again when its tab is shown or its connection ends. */
const readCount = () => act(async () => void (await notificationsApi.unreadCount()));

// AU-R164: a page open while its member is suspended. Its session check had answered before, so the first call the
// service refuses for the suspension makes it check again, whatever the page itself does with that refusal.
describe('useAuthSession after a refused call', () => {
  beforeEach(() => {
    mockReplace.mockReset();
    checks = 0;
    held = undefined;
    sessionReplies = [[200, signedIn]];
    countReply = [403, { code: AUTH_ACCOUNT_RESTRICTED_CODE }];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string) => {
        if (path === held?.path) return held.reply;
        if (path !== '/api/auth/session/resolve') return json(countReply);
        checks += 1;
        const reply = sessionReplies.shift();
        if (!reply) throw new TypeError('offline');
        return json(reply);
      }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('sends the member of an open page to the restriction', async () => {
    sessionReplies.push([200, suspended]);
    await openPage();
    await readCount();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledExactlyOnceWith('/restricted'));
    expect(checks).toBe(2);
  });

  it.each([
    ['for a reconsent', [403, { code: AUTH_RECONSENT_REQUIRED_CODE }]],
    ['for another reason', [403, { code: 'FORBIDDEN' }]],
    ['without a code', [403, {}]],
    ['with the code but another status', [409, { code: AUTH_ACCOUNT_RESTRICTED_CODE }]],
  ] as [string, Reply][])(
    'leaves the session alone when a call is refused %s',
    async (_name, reply) => {
      countReply = reply;
      const { result } = await openPage();
      await readCount();
      expect(checks).toBe(1);
      expect(mockReplace).not.toHaveBeenCalled();
      expect(result.current.page).toMatchObject({ view: 'screen', signedIn: true });
    },
  );

  it('keeps the page while it checks again, and when that check cannot answer', async () => {
    const { result } = await openPage();
    const views: string[] = [];
    await act(async () => {
      await notificationsApi.unreadCount();
      views.push(result.current.session.status);
    });
    await waitFor(() => expect(checks).toBe(2));
    await act(async () => undefined);
    expect([...views, result.current.session.status]).toEqual(['authenticated', 'authenticated']);
    expect(result.current.page).toMatchObject({ view: 'screen', signedIn: true });

    // The next refusal asks again.
    sessionReplies.push([200, suspended]);
    await readCount();
    await waitFor(() => expect(mockReplace).toHaveBeenCalledExactlyOnceWith('/restricted'));
  });

  it('checks once for calls refused together', async () => {
    sessionReplies.push([200, suspended]);
    await openPage();
    await act(async () => {
      await Promise.all([1, 2, 3].map(() => notificationsApi.unreadCount()));
    });
    await waitFor(() => expect(mockReplace).toHaveBeenCalledOnce());
    expect(checks).toBe(2);
  });

  it('does not check again for a session already known to be restricted', async () => {
    sessionReplies = [[200, suspended]];
    await openPage();
    await readCount();
    expect(checks).toBe(1);
  });

  // A late check could set the login cookies again after a logout, or the old ones after a password change. A request that
  // was refused changed no cookie, so the page hears the next refusal, its own included.
  it.each([
    ['a logout', '/api/auth/logout', () => authApi.logout()],
    ['a password change', '/api/auth/change-password', () => accountApi.changePassword('a', 'b')],
    [
      'a password change by email',
      '/api/auth/change-password/email-code',
      () => accountApi.changePasswordWithEmailCode('b'),
    ],
    ['a withdrawal', '/api/auth/delete-account', () => accountApi.deleteAccount('a')],
  ])(
    'does not check again while %s is on its way, and does once it is refused',
    async (_name, path, send) => {
      const { result } = await openPage();
      act(() => result.current.session.cancel());
      let answer = (_reply: Response): void => undefined;
      held = { path, reply: new Promise((resolve) => (answer = resolve)) };
      const sent = send();
      await readCount();
      expect(checks).toBe(1);

      sessionReplies.push([200, suspended]);
      await act(async () => {
        answer(json(countReply));
        await sent;
      });
      await readCount();
      await waitFor(() => expect(mockReplace).toHaveBeenCalledExactlyOnceWith('/restricted'));
      expect(checks).toBe(2);
    },
  );
});
