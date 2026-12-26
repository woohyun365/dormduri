import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountApi, signedInRequest } from '..';

const schema = { safeParse: (data: unknown) => ({ success: true, data }) as const };
const CHECK = '/api/auth/session/resolve';
const CHANGE = '/api/auth/change-password';
const READ = '/api/notifications/unread-count';

/** A BFF whose answers the test gives, in the order the requests came. */
function bff() {
  const asked: { path: string; answer: (status: number, body: unknown) => void }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(
      (path: string) =>
        new Promise<Response>((resolve) => {
          asked.push({
            path,
            answer: (status, body) =>
              resolve(
                new Response(JSON.stringify(body), {
                  status,
                  headers: { 'Content-Type': 'application/json' },
                }),
              ),
          });
        }),
    ),
  );
  return { asked, paths: () => asked.map(({ path }) => path) };
}
const signedIn = {
  status: 'authenticated',
  user: {
    id: 'user-1',
    email: 'member@example.com',
    nickname: '곰두리',
    gender: 'F',
    campus: 'CHUNCHEON',
  },
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

// The bar of the password change page follows the unread count, and the change ends the login that count is read with. A
// session check on the ended login answers signed out and clears the cookies, so one that answers after the change would
// log the member out (docs/policies/authentication.md AU-R76, AU-R163).
describe('a change of the login beside other signed-in calls', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('makes a call refused meanwhile again after the change, without a session check', async () => {
    const { asked, paths } = bff();
    const change = accountApi.changePassword('old', 'new');
    const read = signedInRequest(READ, schema);
    asked[1]!.answer(401, { code: 'AUTH_REQUIRED' });
    await settle();
    expect(paths()).toEqual([CHANGE, READ]);

    asked[0]!.answer(200, { success: true });
    await expect(change).resolves.toEqual({ ok: true, data: null });
    await settle();
    expect(paths()).toEqual([CHANGE, READ, READ]);
    asked[2]!.answer(200, { unreadCount: 3 });
    await expect(read).resolves.toEqual({ ok: true, data: { unreadCount: 3 } });
  });

  it('sends the change after a session check another call began', async () => {
    const { asked, paths } = bff();
    const read = signedInRequest(READ, schema);
    asked[0]!.answer(401, { code: 'AUTH_REQUIRED' });
    await settle();
    const change = accountApi.changePassword('old', 'new');
    await settle();
    expect(paths()).toEqual([READ, CHECK]);

    asked[1]!.answer(200, { status: 'unauthenticated' });
    await settle();
    expect(paths()).toEqual([READ, CHECK, CHANGE]);
    asked[2]!.answer(200, { success: true });
    await expect(change).resolves.toEqual({ ok: true, data: null });
    await expect(read).resolves.toMatchObject({ ok: false, status: 401 });
  });

  it('waits again for a call refused twice while the change itself is made again', async () => {
    const { asked, paths } = bff();
    const last = (path: string) => asked.findLast((request) => request.path === path)!;
    const change = accountApi.changePassword('old', 'new');
    const read = signedInRequest(READ, schema);
    last(READ).answer(401, { code: 'AUTH_REQUIRED' });
    await settle();
    // The access cookie had expired: the change asks the session check and is sent again.
    last(CHANGE).answer(401, { code: 'AUTH_REQUIRED' });
    await settle();
    last(CHECK).answer(200, signedIn);
    await settle();
    expect(paths().filter((path) => path === CHANGE)).toHaveLength(2);

    // The read went out again before the check renewed the cookie, and is refused with the change on its way.
    last(READ).answer(401, { code: 'AUTH_REQUIRED' });
    await settle();
    expect(paths().filter((path) => path === CHECK)).toHaveLength(1);
    expect(paths().filter((path) => path === READ)).toHaveLength(2);

    last(CHANGE).answer(200, { success: true });
    await expect(change).resolves.toEqual({ ok: true, data: null });
    await settle();
    expect(paths().filter((path) => path === CHECK)).toHaveLength(1);
    last(READ).answer(200, { unreadCount: 3 });
    await expect(read).resolves.toEqual({ ok: true, data: { unreadCount: 3 } });
  });

  it('asks the session check when the call is refused after the change too', async () => {
    const { asked, paths } = bff();
    const change = accountApi.changePassword('old', 'new');
    const read = signedInRequest(READ, schema);
    asked[1]!.answer(401, { code: 'AUTH_REQUIRED' });
    await settle();
    asked[0]!.answer(200, { success: true });
    await change;
    await settle();
    asked[2]!.answer(401, { code: 'AUTH_REQUIRED' });
    await settle();
    expect(paths()).toEqual([CHANGE, READ, READ, CHECK]);
    asked[3]!.answer(200, { status: 'unauthenticated' });
    await expect(read).resolves.toMatchObject({ ok: false, status: 401 });
  });
});
