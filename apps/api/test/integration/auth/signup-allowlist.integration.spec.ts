import type { ConfigType } from '@nestjs/config';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import authConfig from '#user/auth/config/auth.config.js';
import { useIntegrationTestSuite } from '#api-test/integration/_support/integration-suite.js';
import {
  applyCodeRequestEnv,
  createAuthHttpBoundary,
  obtainSignupGrant,
  readProductionCodeRequestDefaults,
  signupBody,
} from './auth-http-boundary.fixture.js';

const INVITED = 'invited@kangwon.ac.kr';
const REMOVED = 'removed-later@kangwon.ac.kr';
const OUTSIDER = 'outsider@kangwon.ac.kr';
const SIGNUP_ENV_KEYS = ['AUTH_SIGNUP_MODE', 'AUTH_SIGNUP_ALLOWLIST'] as const;

// Beta sign-up with the allowlist mode: only the invited school addresses get a signup code and sign up.
describe('Beta sign-up allowlist HTTP boundary', () => {
  const previous = new Map(SIGNUP_ENV_KEYS.map((key) => [key, process.env[key]]));
  let restoreCodeRequestEnv: (() => void) | null = null;

  beforeAll(async () => {
    restoreCodeRequestEnv = applyCodeRequestEnv(await readProductionCodeRequestDefaults());
    process.env.AUTH_SIGNUP_MODE = 'allowlist';
    process.env.AUTH_SIGNUP_ALLOWLIST = JSON.stringify([INVITED, REMOVED.toUpperCase()]);
  });
  afterAll(() => {
    restoreCodeRequestEnv?.();
    for (const [key, value] of previous) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  const suite = useIntegrationTestSuite('auth_signup_allowlist');
  const auth = createAuthHttpBoundary(suite);

  beforeEach(async () => {
    auth.resetThrottles();
    await auth.seedSignupReferenceData();
  });

  function authSettings() {
    return suite.app.get<ConfigType<typeof authConfig>>(authConfig.KEY);
  }

  async function outboxCount() {
    return suite.prisma.authMailOutboxEvent.count();
  }

  async function userCount(email: string) {
    return suite.prisma.userAccount.count({ where: { emailNormalized: email } });
  }

  it('answers a school address outside the allowlist with the not-invited code and issues no code or mail', async () => {
    const response = await auth.sendCode('SIGNUP', OUTSIDER).expect(403);

    expect(response.body).toMatchObject({
      success: false,
      code: 'AUTH_SIGNUP_NOT_INVITED',
      error: '베타 기간이라 초대된 계정만 가입할 수 있어요.',
    });
    expect(await auth.verificationCodes(OUTSIDER)).toEqual([]);
    expect(await outboxCount()).toBe(0);
  });

  it('keeps the code request limits in front of the allowlist decision', async () => {
    await auth.sendCode('SIGNUP', OUTSIDER).expect(403);

    const repeated = await auth.sendCode('SIGNUP', OUTSIDER).expect(429);

    expect(repeated.body).toMatchObject({ success: false, code: 'AUTH_CODE_REQUEST_THROTTLED' });
    expect(await outboxCount()).toBe(0);
  });

  it('sends a signup code to an invited address and signs it up', async () => {
    const grant = await obtainSignupGrant(auth, INVITED);

    await auth.signup(signupBody(INVITED), grant).expect(201);

    expect(await userCount(INVITED)).toBe(1);
  });

  it('rejects the signup of an address taken off the allowlist after its code was verified', async () => {
    const grant = await obtainSignupGrant(auth, REMOVED);
    const settings = authSettings();
    const invited = settings.signupAllowlist;
    settings.signupAllowlist = new Set([...invited].filter((email) => email !== REMOVED));
    try {
      const response = await auth.signup(signupBody(REMOVED), grant).expect(403);

      expect(response.body).toMatchObject({ success: false, code: 'AUTH_SIGNUP_NOT_INVITED' });
      expect(await userCount(REMOVED)).toBe(0);
    } finally {
      settings.signupAllowlist = invited;
    }
  });

  it('does not judge password reset code requests', async () => {
    const response = await auth.sendCode('RESET_PASSWORD', OUTSIDER).expect(201);

    expect(response.body).toEqual({ success: true });
  });
});
