import { afterEach, describe, expect, it, vi } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { AuthLoginMetricsService } from '#user/auth/login-attempts/auth-login-metrics.service.js';
import { AuthLoginThrottlerGuard } from '#user/auth/login-attempts/network-throttle/auth-login-throttler.guard.js';
import { buildAuthThrottlerOptions } from '#user/auth/login-attempts/network-throttle/auth-throttle.options.js';
import { createHttpAdapter } from '#platform/http/http-adapter.js';
import { LegalService } from '#compliance/legal/application/legal.service.js';
import { LegalReconsentCommand } from '#compliance/legal/commands/legal-reconsent.command.js';
import { LegalConsentController } from '#compliance/legal/legal-consent.controller.js';
import { LegalController } from '#compliance/legal/legal.controller.js';

// The production default of the shared route limit (auth.config DEFAULT_AUTH_THROTTLE_LIMIT) with the global guard that
// counts a public route, or a request without a session, by address against it (AuthLoginThrottlerGuard). A request that
// carries a session gets another address limit there, and a guard this spec leaves out counts a signed-in member against
// the route limit by account (AccountRequestThrottlerGuard, AU-R165). The Web renders public pages from its own address,
// so without the exemption all visitors' pages would count against one bucket (D-LC17).
const PRODUCTION_LIMIT = 60;

const apps: INestApplication[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

async function createApp() {
  const legalService = {
    getActiveBundle: vi.fn(() => Promise.resolve({})),
    getActiveDocument: vi.fn(() => Promise.resolve({})),
    getDocumentPage: vi.fn(() => Promise.resolve({})),
    getVersionComparison: vi.fn(() => Promise.resolve({})),
    getRevisionNotices: vi.fn(() => Promise.resolve({})),
  };
  const reconsent = { getPending: vi.fn(() => Promise.resolve({ pending: [] })) };
  const module = await Test.createTestingModule({
    imports: [
      ThrottlerModule.forRoot(
        buildAuthThrottlerOptions({
          authThrottleLimit: PRODUCTION_LIMIT,
          authLoginBurstLimit: 30,
          authLoginBurstWindowSeconds: 60,
          authLoginSustainedLimit: 100,
          authLoginSustainedWindowSeconds: 3_600,
        }),
      ),
    ],
    controllers: [LegalController, LegalConsentController],
    providers: [
      AuthLoginMetricsService,
      { provide: APP_GUARD, useClass: AuthLoginThrottlerGuard },
      { provide: LegalService, useValue: legalService },
      { provide: LegalReconsentCommand, useValue: reconsent },
    ],
  }).compile();
  const app = module.createNestApplication(createHttpAdapter(false), { logger: false });
  // The reconsent route reads the signed-in member the authentication guard sets; this spec is about the limit only.
  app.use((req: { authUser?: unknown }, _res: unknown, next: () => void) => {
    req.authUser = { id: 'user-1' };
    next();
  });
  await app.init();
  apps.push(app);
  return app;
}

async function statusesOf(app: INestApplication, path: string, count: number): Promise<number[]> {
  const statuses: number[] = [];
  for (let index = 0; index < count; index += 1) {
    const response = await request(app.getHttpServer() as Parameters<typeof request>[0]).get(path);
    statuses.push(response.status);
  }
  return statuses;
}

describe('legal public reading and the shared per-address limit', () => {
  // The three readings the Web renders pages with (the document page, which the Web proxy also calls to check a version
  // address, the article comparison and the revision notices) are outside the shared limit: a crawler or a script on
  // one page must not turn every visitor to the last success copy.
  it.each([
    ['document page', '/api/legal/documents/PRIVACY_POLICY/page'],
    ['article comparison', '/api/legal/documents/PRIVACY_POLICY/versions/2026-11-20/comparison'],
    ['revision notices', '/api/legal/revision-notices'],
  ])('answers the %s past the shared limit', async (_label, path) => {
    const app = await createApp();

    const statuses = await statusesOf(app, path, PRODUCTION_LIMIT + 1);

    expect(statuses.filter((status) => status !== 200)).toEqual([]);
  });

  // They keep the shared limit. The signup screen reads the bundle through a BFF route that forwards the visitor address,
  // and the old active document endpoint has no Web caller: both are public and count by address. Reconsent counts by
  // account for a signed-in member (AU-R165) and by address without a session, as here.
  it.each([
    ['active bundle', '/api/legal/documents/active-bundle'],
    ['old active document', '/api/legal/documents/PRIVACY_POLICY/active'],
    ['pending reconsent', '/api/legal/consents/pending'],
  ])('keeps the shared limit on the %s', async (_label, path) => {
    const app = await createApp();

    const statuses = await statusesOf(app, path, PRODUCTION_LIMIT + 1);

    expect(statuses.slice(0, PRODUCTION_LIMIT).every((status) => status === 200)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
  });
});
