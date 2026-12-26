import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST as postLogin } from '../login/route';
import { POST as postLogout } from '../logout/route';
import { POST as postResolve } from '../session/resolve/route';
import { POST as postSignup } from '../signup/route';

const ACCESS = `v1.mark-access.${'a'.repeat(43)}`;
const RENEWAL = `v1.mark-renewal.${'b'.repeat(43)}`;
const LOGIN = { 'auth-token': ACCESS, 'auth-renewal-token': RENEWAL };
const MARK = 'auth-restricted';
const tokens = { accessToken: ACCESS, renewalToken: RENEWAL, rememberMe: false };
const restriction = { status: 'SUSPENDED', suspendedUntil: null };
const user = {
  id: 'user-1',
  email: 'student@kangwon.ac.kr',
  nickname: '테스터',
  gender: 'F',
  campus: 'CHUNCHEON',
};

function request(path: string, cookies: Record<string, string>, body?: object) {
  return new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      cookie: Object.entries(cookies)
        .map(([name, value]) => `${name}=${value}`)
        .join('; '),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

function upstreamAnswers(...bodies: object[]) {
  const answers = bodies.map((body) => () => Response.json(body));
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => answers.shift()!()),
  );
}

const resolve = (cookies: Record<string, string>) =>
  postResolve(request('/api/auth/session/resolve', cookies));
const login = (cookies: Record<string, string> = {}) =>
  postLogin(
    request('/api/auth/login', cookies, {
      email: user.email,
      password: 'pass1234',
      rememberMe: false,
    }),
  );
/** What an answer does to the mark: nothing, sets it or takes it away. */
function markOf(response: Response) {
  const line = response.headers.getSetCookie().find((cookie) => cookie.startsWith(`${MARK}=`));
  if (line === undefined) return 'untouched';
  return /max-age=0/iu.test(line) ? 'cleared' : 'set';
}

// AU-R164: the mark only picks the frame of the first draw. It goes with every answer that says the account is
// suspended, and leaves with one that says it is not or that the login is over.
describe('the restricted mark cookie', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is set by a login and a session check of a suspended account, without what the restriction is', async () => {
    upstreamAnswers({ success: true, ...tokens, restriction });
    const loggedIn = await login();
    expect(markOf(loggedIn)).toBe('set');

    upstreamAnswers({ authenticated: true, user, restriction });
    const checked = await resolve(LOGIN);
    expect(markOf(checked)).toBe('set');
    const line = checked.headers.getSetCookie().find((cookie) => cookie.startsWith(`${MARK}=`));
    expect(line).toMatch(/^auth-restricted=1;/u);
    expect(line?.toLowerCase()).toContain('httponly');
    expect(line?.toLowerCase()).toContain('samesite=lax');
    expect(line?.toLowerCase()).toContain('path=/');
  });

  it('is set by a check that had to renew the login first', async () => {
    upstreamAnswers(
      { authenticated: false, reason: 'ACCESS_EXPIRED' },
      { success: true, ...tokens },
      { authenticated: true, user, restriction },
    );
    expect(markOf(await resolve(LOGIN))).toBe('set');
  });

  // A login that ends with the browser leaves no mark behind for the next person at that computer.
  it('lives as long as its login: a kept one for its week, any other until the browser closes', async () => {
    const lifetime = (response: Response) =>
      /max-age=(\d+)/iu.exec(
        response.headers.getSetCookie().find((cookie) => cookie.startsWith(`${MARK}=`)) ?? '',
      )?.[1] ?? 'browser';
    const renewed = (rememberMe: boolean) => {
      upstreamAnswers(
        { authenticated: false, reason: 'ACCESS_EXPIRED' },
        { success: true, ...tokens, rememberMe },
        { authenticated: true, user, restriction },
      );
      return resolve({ ...LOGIN, [MARK]: '1' });
    };
    const week = String(7 * 24 * 60 * 60);
    for (const [rememberMe, expected] of [
      [true, week],
      [false, 'browser'],
    ] as const) {
      upstreamAnswers({ success: true, ...tokens, rememberMe, restriction });
      const loggedIn = await login();
      expect([markOf(loggedIn), lifetime(loggedIn)]).toEqual(['set', expected]);
      const checked = await renewed(rememberMe);
      expect([markOf(checked), lifetime(checked)]).toEqual(['set', expected]);
    }

    // A check that renewed nothing does not know which login it is: a new mark ends with the browser, one already there
    // keeps its own end.
    upstreamAnswers({ authenticated: true, user, restriction });
    expect(lifetime(await resolve(LOGIN))).toBe('browser');
    upstreamAnswers({ authenticated: true, user, restriction });
    expect(markOf(await resolve({ ...LOGIN, [MARK]: '1' }))).toBe('untouched');
  });

  it('leaves once a check or a login says the account is not suspended', async () => {
    upstreamAnswers({ authenticated: true, user });
    expect(markOf(await resolve({ ...LOGIN, [MARK]: '1' }))).toBe('cleared');

    upstreamAnswers({ success: true, ...tokens });
    expect(markOf(await login({ [MARK]: '1' }))).toBe('cleared');
  });

  it('leaves with the login: a logout, a check that ends it, one without a login, and a new account', async () => {
    upstreamAnswers({ success: true });
    expect(markOf(await postLogout(request('/api/auth/logout', { ...LOGIN, [MARK]: '1' })))).toBe(
      'cleared',
    );
    upstreamAnswers({ authenticated: false, reason: 'SESSION_REVOKED' });
    expect(markOf(await resolve({ ...LOGIN, [MARK]: '1' }))).toBe('cleared');
    expect(markOf(await resolve({ [MARK]: '1' }))).toBe('cleared');
    upstreamAnswers({ success: true, ...tokens, user });
    const signup = {
      email: user.email,
      password: 'pass1234',
      nickname: '테스터',
      gender: 'F',
      campus: 'CHUNCHEON',
      collegeCode: 'CHUNCHEON_IT',
      birthYear: 2001,
      legalAcceptances: {
        termsVersionId: 'terms-2026-06-22',
        personalDataConsentVersionId: 'personal-data-2026-06-22',
        ageNoticeVersionId: 'age-2026-06-22',
        privacyPolicyVersionIdShown: 'privacy-2026-06-22',
      },
    };
    expect(markOf(await postSignup(request('/api/auth/signup', { [MARK]: '1' }, signup)))).toBe(
      'cleared',
    );
  });

  it('is left alone by a check that could not answer, and by every check of a member without it', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('offline'))),
    );
    expect(markOf(await resolve({ ...LOGIN, [MARK]: '1' }))).toBe('untouched');

    upstreamAnswers({ authenticated: true, user });
    expect(markOf(await resolve(LOGIN))).toBe('untouched');
    expect(markOf(await resolve({}))).toBe('untouched');
  });
});
