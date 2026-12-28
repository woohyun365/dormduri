import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryLogin, tellSession } from '../pageMemory';
import type { SessionCheckAnswer } from './auth-api.types';
import { authApi } from './client';
import { askSession, cutSessionCheck, sessionChecked, sessionCheckRuns } from './session-check';

vi.mock('./client', () => ({ authApi: { resolveSession: vi.fn() } }));
const resolve = vi.mocked(authApi.resolveSession);

const user = {
  id: 'user-1',
  email: 'user@kangwon.ac.kr',
  nickname: '테스터',
  gender: 'F',
  campus: 'CHUNCHEON',
} as const;
const authenticated = { status: 'authenticated', user } as const;
const noAnswer = { status: 'unavailable', code: 'AUTH_SESSION_UNAVAILABLE' } as const;
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** The next request to the check, answered when the test says so. */
function held() {
  let answer: (value: SessionCheckAnswer) => void = () => undefined;
  resolve.mockImplementationOnce(() => new Promise((give) => (answer = give)));
  return (value: SessionCheckAnswer) => answer(value);
}

describe('the one session check of a tab', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resolve.mockReset();
  });
  afterEach(() => {
    cutSessionCheck();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('answers everyone who asks while it runs with one request', async () => {
    const answer = held();
    const asked = [askSession(), askSession({ once: true }), askSession()];
    await pass(0);
    answer(authenticated);
    await expect(Promise.all(asked)).resolves.toEqual([
      authenticated,
      authenticated,
      authenticated,
    ]);
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(sessionCheckRuns()).toBe(false);
  });

  it('is asked again until it is answered, and a press does not outwait an attempt that failed', async () => {
    resolve.mockResolvedValueOnce(noAnswer).mockResolvedValueOnce(authenticated);
    const page = askSession();
    const press = askSession({ once: true });
    await expect(press).resolves.toBeNull();
    expect(sessionCheckRuns()).toBe(true);
    await pass(1_000);
    await expect(page).resolves.toEqual(authenticated);
  });

  it('is asked at once by a press that comes between two attempts', async () => {
    resolve.mockResolvedValueOnce(noAnswer);
    const page = askSession();
    await pass(0);
    resolve.mockResolvedValueOnce(authenticated);
    await expect(askSession({ once: true })).resolves.toEqual(authenticated);
    await expect(page).resolves.toEqual(authenticated);
  });

  it('is not asked before its time when the service refused it as one too many, not even by a press', async () => {
    resolve.mockResolvedValueOnce({ ...noAnswer, asked: { limited: true, seconds: 30 } });
    void askSession();
    await pass(0);
    await expect(askSession({ once: true })).resolves.toBeNull();
    await pass(29_000);
    expect(resolve).toHaveBeenCalledTimes(1);
    resolve.mockResolvedValueOnce(authenticated);
    await pass(2_000);
    expect(resolve).toHaveBeenCalledTimes(2);
  });

  it('ends when nobody waits for it any more', async () => {
    resolve.mockResolvedValue(noAnswer);
    const page = new AbortController();
    const asked = askSession({ signal: page.signal });
    await pass(0);
    page.abort();
    await expect(asked).resolves.toBeNull();
    await pass(60_000);
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(sessionCheckRuns()).toBe(false);
  });

  it('gives no answer once it is cut, and a fresh one begins after the one that runs', async () => {
    const late = held();
    const asked = askSession();
    await pass(0);
    cutSessionCheck();
    expect(resolve.mock.calls[0]![0]?.aborted).toBe(true);
    late(authenticated);
    await expect(asked).resolves.toBeNull();

    const first = held();
    const second = held();
    void askSession();
    const fresh = askSession({ fresh: true });
    await pass(0);
    expect(resolve).toHaveBeenCalledTimes(2);
    first(authenticated);
    await pass(0);
    expect(resolve).toHaveBeenCalledTimes(3);
    second({ status: 'unauthenticated' });
    await expect(fresh).resolves.toEqual({ status: 'unauthenticated' });
  });

  it('is asked anew when another tab changed the login meanwhile, and its old answer counts for nothing', async () => {
    const late = held();
    const answer = held();
    const asked = askSession();
    await pass(0);
    const other = new BroadcastChannel('dormduri-login');
    other.postMessage('changed');
    await vi.waitFor(() => expect(resolve.mock.calls[0]![0]?.aborted).toBe(true));
    other.close();
    late(authenticated);
    await vi.waitFor(() => expect(resolve).toHaveBeenCalledTimes(2));
    expect(resolve.mock.calls[1]![0]?.aborted).toBe(false);
    answer({ status: 'unauthenticated' });
    await expect(asked).resolves.toEqual({ status: 'unauthenticated' });
  });

  // Next's browsers start at Safari 16.4 and Chrome 111, and Promise.withResolvers came later (17.4 and 119).
  it('runs in a browser without Promise.withResolvers, and lets a call go out once it answered', async () => {
    vi.spyOn(Promise, 'withResolvers').mockImplementation(() => {
      throw new TypeError('Promise.withResolvers is not a function');
    });
    tellSession(authenticated);
    expect(sessionChecked({ once: true })).toBe(true);
    const answer = held();
    void askSession();
    const goes = vi.fn();
    const call = Promise.resolve(sessionChecked({ once: true })).then(goes);
    await pass(0);
    expect(goes).not.toHaveBeenCalled();
    answer(authenticated);
    await call;
    expect(goes).toHaveBeenCalledWith(true);
    expect(sessionChecked({ once: true })).toBe(true);
  });

  it('lets no call go out when the answer is for another member', async () => {
    tellSession(authenticated);
    const login = memoryLogin();
    const answer = held();
    void askSession();
    const call = sessionChecked({ once: false });
    await pass(0);
    answer({ status: 'authenticated', user: { ...user, id: 'user-2' } });
    await expect(call).resolves.toBe(false);
    expect(memoryLogin()).not.toBe(login);
  });
});
