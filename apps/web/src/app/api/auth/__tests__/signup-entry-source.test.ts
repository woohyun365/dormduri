import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBffRequest, firstFetchInit, stubJsonFetch } from '@/test/bff-route';
import { POST } from '../signup/route';

const LINK_ID = '6f1c0c0e-6c1f-4f0e-9a53-0d1f5a3f7b11';
const body = {
  email: 'student@kangwon.ac.kr',
  password: 'pass1234',
  nickname: '테스터',
  gender: 'M',
  campus: 'CHUNCHEON',
  collegeCode: 'CHUNCHEON_IT',
  birthYear: 2001,
  legalAcceptances: {
    termsVersionId: 'terms',
    personalDataConsentVersionId: 'personal-data',
    ageNoticeVersionId: 'age',
    privacyPolicyVersionIdShown: 'privacy',
  },
};
const signedUp = {
  success: true,
  accessToken: `v1.session-access.${'a'.repeat(43)}`,
  renewalToken: `v1.session-renewal.${'b'.repeat(43)}`,
  rememberMe: false,
  user: {
    id: 'user-1',
    email: body.email,
    nickname: body.nickname,
    gender: 'M',
    campus: 'CHUNCHEON',
  },
};
const signup = (cookie: string, headers: Record<string, string> = {}) =>
  POST(
    createBffRequest('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie, ...headers },
      body: JSON.stringify(body),
    }),
  );
const sourceOf = (fetchMock: ReturnType<typeof stubJsonFetch>) =>
  (firstFetchInit(fetchMock).headers as Record<string, string>)['x-signup-source'];

describe('the entry source of a signup', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('hands the kept source on with the signup and drops the cookie once it is done', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-06T12:00:00+09:00') });
    const fetchMock = stubJsonFetch(signedUp);
    const response = await signup(
      `entry-channel=PRINT.LANDING.${LINK_ID}.2027-01-04.2027-01-06.visited~signup_opened`,
    );

    expect(sourceOf(fetchMock)).toBe(`PRINT;LANDING;${LINK_ID}`);
    expect(response.cookies.get('entry-channel')).toMatchObject({ value: '', maxAge: 0 });
    await expect(response.json()).resolves.toMatchObject({ success: true });
  });

  it('drops the cookie of a signal answered while the signup was on its way', async () => {
    stubJsonFetch(signedUp);
    expect((await signup('')).cookies.get('entry-channel')?.maxAge).toBe(0);
  });

  it('signs up without a source when the cookie cannot be read or the browser writes the header', async () => {
    const fetchMock = stubJsonFetch(signedUp);
    const response = await signup('entry-channel=SEARCH', { 'x-signup-source': 'AD;LANDING;-' });

    expect(sourceOf(fetchMock)).toBeUndefined();
    await expect(response.json()).resolves.toMatchObject({ success: true });
  });

  it('keeps the cookie of a signup that was refused', async () => {
    stubJsonFetch(
      { success: false, code: 'AUTH_NICKNAME_ALREADY_TAKEN', userActionable: true },
      409,
    );
    expect((await signup('')).cookies.get('entry-channel')).toBeUndefined();
  });
});
