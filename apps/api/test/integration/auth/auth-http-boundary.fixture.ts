import { Client } from 'pg';
import request from 'supertest';
import { vi } from 'vitest';
import { getStorageToken, type ThrottlerStorageService } from '@nestjs/throttler';
import { AUTH_VERIFICATION_GRANT_HEADER } from '@repo/account-contract';
import {
  DEFAULT_AUTH_PERSISTENCE_HMAC_KEY_VERSION,
  DEFAULT_AUTH_PERSISTENCE_HMAC_SECRET,
} from '#user/auth/config/auth.config.js';
import { AuthMailDispatcherService } from '#user/auth/mail/auth-mail-dispatcher.service.js';
import { AuthMailEnvelopeReader } from '#user/auth/mail/auth-mail-envelope-reader.service.js';
import { hashAuthPersistenceDimension } from '@repo/account-data-access';
import { normalizeForModeration } from '@repo/moderation-util';
import { createIntegrationAdminPrisma } from '#api-test/integration/_support/integration-db.js';
import type { IntegrationTestSuiteHandle } from '#api-test/integration/_support/integration-suite.js';
import { insertSignupLegalDocumentVersions } from '#api-test/integration/_support/fixtures/legal-documents.fixture.js';

// HTTP boundary harness for the auth integration specs that pin the auth boundaries at the API layer: requests go
// through the real routes, guards and throttles, codes come from the encrypted outbox envelope, and time
// boundaries are made by moving rows back on the database clock with the suite admin connection.

export type VerificationPurpose = 'SIGNUP' | 'RESET_PASSWORD';

/** The code mail of each purpose; the change code is asked for by a signed-in member (AU-R157). */
const CODE_MAIL_KIND = {
  SIGNUP: 'SIGNUP_VERIFICATION',
  RESET_PASSWORD: 'PASSWORD_RESET_VERIFICATION',
  CHANGE_PASSWORD: 'PASSWORD_CHANGE_VERIFICATION',
  // A recovery code goes to the address a member typed; a find-email code to a registered recovery address (AU-R161).
  RECOVERY_EMAIL: 'RECOVERY_EMAIL_VERIFICATION',
  FIND_EMAIL: 'FIND_EMAIL_VERIFICATION',
} as const;

export const SIGNUP_LEGAL_IDS = {
  termsVersionId: 'auth-http-terms',
  privacyPolicyVersionIdShown: 'auth-http-privacy',
  personalDataConsentVersionId: 'auth-http-personal-data-consent',
  ageNoticeVersionId: 'auth-http-age-notice',
} as const;

export const SIGNUP_PASSWORD = 'Boundary2468';
export const RESERVED_NICKNAME = '운영자';

const CODE_REQUEST_ENV_KEYS = [
  'CODE_REQUEST_COOLDOWN_SECONDS',
  'CODE_REQUEST_BACKSTOP_WINDOW_SECONDS',
  'CODE_REQUEST_BACKSTOP_LIMIT',
] as const;

export interface CodeRequestDefaults {
  readonly cooldownSeconds: number;
  readonly backstopWindowSeconds: number;
  readonly backstopLimit: number;
}

/**
 * The code request limits the production process gets without overrides: the defaults depend on NODE_ENV,
 * so the config module is evaluated again with NODE_ENV=production.
 */
export async function readProductionCodeRequestDefaults(): Promise<CodeRequestDefaults> {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  vi.resetModules();
  try {
    const config = await import('#user/auth/config/auth.config.js');
    return {
      cooldownSeconds: config.DEFAULT_CODE_REQUEST_COOLDOWN_SECONDS,
      backstopWindowSeconds: config.DEFAULT_CODE_REQUEST_BACKSTOP_WINDOW_SECONDS,
      backstopLimit: config.DEFAULT_CODE_REQUEST_BACKSTOP_LIMIT,
    };
  } finally {
    if (previous === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = previous;
    }
    vi.resetModules();
  }
}

/** Sets the code request env before the app is created and returns a restore function. */
export function applyCodeRequestEnv(defaults: CodeRequestDefaults): () => void {
  const previous = new Map(CODE_REQUEST_ENV_KEYS.map((key) => [key, process.env[key]]));
  process.env.CODE_REQUEST_COOLDOWN_SECONDS = String(defaults.cooldownSeconds);
  process.env.CODE_REQUEST_BACKSTOP_WINDOW_SECONDS = String(defaults.backstopWindowSeconds);
  process.env.CODE_REQUEST_BACKSTOP_LIMIT = String(defaults.backstopLimit);
  return () => {
    for (const [key, value] of previous) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  };
}

function subjectKeyOf(email: string): string {
  return hashAuthPersistenceDimension(
    'subject',
    email.trim().toLowerCase(),
    DEFAULT_AUTH_PERSISTENCE_HMAC_SECRET,
    DEFAULT_AUTH_PERSISTENCE_HMAC_KEY_VERSION,
  );
}

export function signupBody(email: string, overrides: Record<string, unknown> = {}) {
  return {
    email,
    password: SIGNUP_PASSWORD,
    nickname: '경계가입',
    gender: 'F',
    campus: 'CHUNCHEON',
    collegeCode: 'CHUNCHEON_IT',
    birthYear: 2003,
    legalAcceptances: { ...SIGNUP_LEGAL_IDS },
    ...overrides,
  };
}

export function createAuthHttpBoundary(suite: IntegrationTestSuiteHandle) {
  const server = () => suite.app.getHttpServer() as Parameters<typeof request>[0];

  async function adminQuery(sql: string, params: unknown[] = []): Promise<number> {
    const client = new Client({ connectionString: suite.databaseSandbox.databaseUrl });
    await client.connect();
    try {
      return (await client.query(sql, params)).rowCount ?? 0;
    } finally {
      await client.end();
    }
  }

  return {
    server,
    adminQuery,

    /** Empties the in-memory IP and admission throttles, as if their windows had passed. */
    resetThrottles() {
      suite.app.get<ThrottlerStorageService>(getStorageToken()).onApplicationShutdown();
    },

    async seedSignupReferenceData() {
      await suite.prisma.campusMaster.createMany({
        data: [
          { code: 'CHUNCHEON', nameKo: '춘천캠퍼스', isOperated: true, sortOrder: 1 },
          { code: 'SAMCHEOK', nameKo: '삼척캠퍼스', isOperated: false, sortOrder: 2 },
        ],
      });
      await suite.prisma.collegeMaster.createMany({
        data: [
          { code: 'CHUNCHEON_IT', campusCode: 'CHUNCHEON', nameKo: 'IT대학', sortOrder: 1 },
          {
            code: 'SAMCHEOK_ENGINEERING',
            campusCode: 'SAMCHEOK',
            nameKo: '삼척공학대학',
            sortOrder: 1,
          },
        ],
      });
      await insertSignupLegalDocumentVersions(
        suite.databaseSandbox,
        SIGNUP_LEGAL_IDS,
        'auth-http',
        await suite.prisma.getDatabaseNow(),
      );
      // The app role reads the word list and does not write it.
      const admin = createIntegrationAdminPrisma(suite.databaseSandbox);
      try {
        await admin.moderationTerm.create({
          data: {
            term: RESERVED_NICKNAME,
            normalizedTerm: normalizeForModeration(RESERVED_NICKNAME),
            category: 'RESERVED_NICKNAME',
            matchMode: 'EXACT',
            surface: 'NICKNAME',
          },
        });
      } finally {
        await admin.$disconnect();
      }
    },

    sendCode(purpose: VerificationPurpose, email: string) {
      return request(server())
        .post(purpose === 'SIGNUP' ? '/auth/send-signup-code' : '/auth/send-reset-code')
        .send({ email });
    },

    verifyCode(purpose: VerificationPurpose, email: string, code: string) {
      return request(server())
        .post(purpose === 'SIGNUP' ? '/auth/verify-email-code' : '/auth/verify-reset-code')
        .send({ email, code });
    },

    /**
     * Reads the code of the newest pending mail of the purpose from its encrypted envelope, then delivers
     * the pending mail through the stub sender so the code becomes active.
     */
    async takeIssuedCode(purpose: keyof typeof CODE_MAIL_KIND, email: string): Promise<string> {
      const event = await suite.prisma.authMailOutboxEvent.findFirstOrThrow({
        where: { mailKind: CODE_MAIL_KIND[purpose], status: 'PENDING' },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
      const envelope = suite.app.get(AuthMailEnvelopeReader).decrypt({
        payloadCiphertext: requireBytes(event.payloadCiphertext),
        payloadIv: requireBytes(event.payloadIv),
        payloadAuthTag: requireBytes(event.payloadAuthTag),
        keyVersion: event.keyVersion,
      });
      if (
        envelope.mailKind === 'PASSWORD_CHANGED' ||
        envelope.mailKind === 'LEGAL_REVISION_NOTICE' ||
        envelope.email !== email.toLowerCase()
      ) {
        throw new Error(`pending ${purpose} mail is not for ${email}`);
      }
      await suite.app.get(AuthMailDispatcherService).dispatchOnce();
      return envelope.code;
    },

    /** Moves this subject's code request log back so cooldown and backstop windows read it as older. */
    ageCodeRequests(email: string, seconds: number) {
      return adminQuery(
        `UPDATE "VerificationCodeRequestLog" SET "createdAt" = "createdAt" - make_interval(secs => $1)
         WHERE "subjectKey" = $2`,
        [seconds, subjectKeyOf(email)],
      );
    },

    /** Moves this subject's codes (issue, expiry, verification and grant times) back on the database clock. */
    ageVerificationCodes(email: string, seconds: number) {
      return adminQuery(
        `UPDATE "VerificationCode" SET
           "issuedAt" = "issuedAt" - make_interval(secs => $1),
           "codeExpiresAt" = "codeExpiresAt" - make_interval(secs => $1),
           "activatedAt" = "activatedAt" - make_interval(secs => $1),
           "verifiedAt" = "verifiedAt" - make_interval(secs => $1),
           "grantExpiresAt" = "grantExpiresAt" - make_interval(secs => $1)
         WHERE "subjectKey" = $2`,
        [seconds, subjectKeyOf(email)],
      );
    },

    signup(body: Record<string, unknown>, grant?: string) {
      const call = request(server()).post('/auth/signup');
      return (grant ? call.set(AUTH_VERIFICATION_GRANT_HEADER, grant) : call).send(body);
    },

    validateNickname(nickname: string, grant?: string) {
      const call = request(server()).post('/auth/signup/validate-nickname');
      return (grant ? call.set(AUTH_VERIFICATION_GRANT_HEADER, grant) : call).send({ nickname });
    },

    verificationCodes(email: string) {
      return suite.prisma.verificationCode.findMany({
        where: { subjectKey: subjectKeyOf(email) },
        orderBy: { issuedAt: 'asc' },
      });
    },
  };
}

export type AuthHttpBoundary = ReturnType<typeof createAuthHttpBoundary>;

/** Requests a signup code, delivers it and verifies it, returning the signup grant. */
export async function obtainSignupGrant(auth: AuthHttpBoundary, email: string): Promise<string> {
  await auth.sendCode('SIGNUP', email).expect(201, { success: true });
  const code = await auth.takeIssuedCode('SIGNUP', email);
  const verified = await auth.verifyCode('SIGNUP', email, code).expect(201);
  const body = verified.body as { success: boolean; signupGrant?: string };
  if (!body.success || !body.signupGrant) {
    throw new Error(`signup code verification failed: ${JSON.stringify(body)}`);
  }
  return body.signupGrant;
}

export function retryAfterHeader(response: { headers: Record<string, unknown> }): number {
  return Number(response.headers['retry-after']);
}

function requireBytes(value: Uint8Array | null): Uint8Array {
  if (!value) {
    throw new Error('outbox envelope payload is missing');
  }
  return value;
}
