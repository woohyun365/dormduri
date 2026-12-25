import request from 'supertest';
import { expect } from 'vitest';
import { AUTH_CLIENT_KIND_HEADER } from '@repo/account-contract';
import { hashPassword } from '#user/auth/credentials/password-hashing/password-hash.js';
import type { IntegrationTestSuiteHandle } from '#api-test/integration/_support/integration-suite.js';

// Session HTTP helpers shared by the device list and reconsent gate specs. Requests carry tokens in the
// Authorization header and the request body only, as an app does; the API never sets cookies.

export const SESSION_PASSWORD = 'Boundary2468';

export const USER_AGENTS = {
  chromeMac:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  safariIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  app: 'Dormduri/1.0 (iPhone; iOS 18.1)',
} as const;

export interface SignedIn {
  accessToken: string;
  renewalToken: string;
  sessionId: string;
}

interface SignInOptions {
  userAgent?: string;
  clientKind?: string;
  rememberMe?: boolean;
}

export function createSessionHttp(suite: IntegrationTestSuiteHandle) {
  const server = () => suite.app.getHttpServer() as Parameters<typeof request>[0];

  function withClient(call: request.Test, options: SignInOptions) {
    const withAgent = options.userAgent ? call.set('User-Agent', options.userAgent) : call;
    return options.clientKind
      ? withAgent.set(AUTH_CLIENT_KIND_HEADER, options.clientKind)
      : withAgent;
  }

  return {
    server,

    /** A member who can sign in: verified address, display identity and the shared password. */
    async createAccount(email: string) {
      const now = await suite.prisma.getDatabaseNow();
      const nickname = `기기${String.fromCharCode(0xac00 + (await suite.prisma.userAccount.count()))}`;
      return suite.prisma.userAccount.create({
        data: {
          email,
          emailNormalized: email,
          emailVerifiedAt: now,
          displayIdentity: { create: { nickname, nicknameNormalized: nickname } },
          passwordCredential: { create: { passwordHash: await hashPassword(SESSION_PASSWORD) } },
          profileBasics: { create: { gender: 'F', campus: 'CHUNCHEON' } },
        },
        include: { passwordCredential: true },
      });
    },

    login(email: string, options: SignInOptions = {}) {
      return withClient(request(server()).post('/auth/login'), options).send({
        email,
        password: SESSION_PASSWORD,
        rememberMe: options.rememberMe ?? false,
      });
    },

    async signIn(email: string, options: SignInOptions = {}): Promise<SignedIn> {
      const response = await this.login(email, options).expect(200);
      const body = response.body as { success: boolean; accessToken: string; renewalToken: string };
      expect(body.success, JSON.stringify(body)).toBe(true);
      return {
        accessToken: body.accessToken,
        renewalToken: body.renewalToken,
        sessionId: body.accessToken.split('.')[1]!,
      };
    },

    currentSession(accessToken: string) {
      return request(server()).get('/auth/session').set('Authorization', `Bearer ${accessToken}`);
    },

    renew(renewalToken: string) {
      return request(server()).post('/auth/renew-session').send({ renewalToken });
    },

    logout(accessToken: string, renewalToken: string) {
      return request(server())
        .post('/auth/logout')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ renewalToken });
    },

    listSessions(accessToken: string) {
      return request(server()).get('/auth/sessions').set('Authorization', `Bearer ${accessToken}`);
    },

    revokeSession(accessToken: string, sessionId: string) {
      return request(server())
        .delete(`/auth/sessions/${sessionId}`)
        .set('Authorization', `Bearer ${accessToken}`);
    },

    /** Whether the access token still opens a session, and the rejection reason when it does not. */
    async sessionState(accessToken: string) {
      const body = (await this.currentSession(accessToken).expect(200)).body as {
        authenticated: boolean;
        reason?: string;
      };
      return body.authenticated ? 'authenticated' : body.reason;
    },
  };
}

export type SessionHttp = ReturnType<typeof createSessionHttp>;
