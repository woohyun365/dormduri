import { RequestMethod, type DynamicModule, type Type } from '@nestjs/common';
import { METHOD_METADATA, MODULE_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { BACKOFFICE_PERMISSIONS } from '#operator/access-control/permissions.js';
import {
  describeRouteAccess,
  ROUTE_ACCESS_METADATA,
  type RouteAccess,
} from '#platform/security/route-access.js';
import { BackofficeAppModule } from '../../src/app/app.module.js';
import { loadBackofficeSettings } from '#platform/config/backoffice-settings.js';
import { BackofficeLogger } from '#platform/observability/backoffice-logger.js';
import { SystemClock } from '#platform/time/clock.js';

/**
 * Every route of the backoffice API and the access rule it declares (default deny, README §4). A new
 * route fails this test until it declares a rule and is added here, so no route opens silently.
 */
const EXPECTED_ROUTE_ACCESS: Record<string, string> = {
  'GET /health/live': 'public',
  'GET /health/ready': 'public',
  'GET /internal/metrics': 'public',
  'POST /auth/login/password': 'public',
  'POST /auth/login/passkey': 'public',
  'POST /auth/login/totp': 'public',
  'POST /auth/login/recovery-code': 'public',
  'POST /auth/registration/options': 'public',
  'POST /auth/registration': 'public',
  'POST /auth/password-reset': 'public',
  'GET /auth/session': 'session+recovery',
  'POST /auth/logout': 'session+recovery',
  'POST /auth/passkeys/options': 'session+recovery',
  'POST /auth/passkeys': 'session+recovery',
  'POST /auth/reauthentication/options': 'session',
  'POST /auth/reauthentication': 'session',
  'POST /auth/totp/confirm': 'session',
  'POST /auth/totp': 'session+reauth',
  'POST /auth/recovery-codes': 'session+reauth',
  'POST /auth/password': 'session+reauth',
  'GET /accounts': 'admin:account:invite',
  'POST /accounts/invitations': 'admin:account:invite',
  'POST /accounts/invitations/:invitationId/revoke': 'admin:account:invite',
  'POST /accounts/:accountId/deactivate': 'admin:account:deactivate+reauth',
  'POST /accounts/:accountId/password-reset': 'admin:account:password-reset+reauth',
  'GET /access/roles': 'session',
  'GET /access/requests': 'admin:access:request|admin:access:approve',
  'POST /access/requests': 'admin:access:request+reauth',
  'POST /access/requests/:requestId/approve': 'admin:access:approve+reauth',
  'POST /access/requests/:requestId/reject': 'admin:access:approve+reauth',
  'POST /access/requests/:requestId/cancel': 'admin:access:request',
  'GET /audit/events': 'admin:audit:read',
  'POST /audit/reviews': 'admin:audit:review',
  'GET /legal/documents': 'admin:legal:edit|admin:legal:approve',
  'GET /legal/versions/:versionId': 'admin:legal:edit|admin:legal:approve',
  'POST /legal/versions/:versionId/withdraw-requests': 'admin:legal:edit+reauth',
  'GET /legal/drafts': 'admin:legal:edit|admin:legal:approve',
  'POST /legal/drafts': 'admin:legal:edit',
  'GET /legal/drafts/:draftId': 'admin:legal:edit|admin:legal:approve',
  'PUT /legal/drafts/:draftId': 'admin:legal:edit',
  'POST /legal/drafts/:draftId/discard': 'admin:legal:edit',
  'POST /legal/drafts/:draftId/publish-requests': 'admin:legal:edit+reauth',
  'GET /legal/requests': 'admin:legal:edit|admin:legal:approve',
  'GET /legal/requests/:requestId': 'admin:legal:edit|admin:legal:approve',
  'POST /legal/requests/:requestId/approve': 'admin:legal:approve+reauth',
  'POST /legal/requests/:requestId/reject': 'admin:legal:approve+reauth',
  'POST /legal/requests/:requestId/cancel': 'admin:legal:edit',
  'GET /support/tickets': 'admin:support:read',
  'GET /support/tickets/:ticketId': 'admin:support:read',
  'GET /support/tickets/:ticketId/state': 'admin:support:read+background',
  'GET /support/tickets/:ticketId/latest': 'admin:support:read+background',
  'POST /support/tickets/:ticketId/replies': 'admin:support:reply',
  'POST /support/tickets/:ticketId/resolve': 'admin:support:reply',
  'GET /appeals': 'admin:appeal:decide',
  'POST /appeals': 'admin:appeal:decide',
  'GET /appeals/:ticketId': 'admin:appeal:decide',
  'POST /appeals/:ticketId/decision': 'admin:appeal:decide',
  'GET /reports': 'admin:report:read',
  'GET /reports/:reportId': 'admin:report:read',
  'POST /reports/:reportId/review-start': 'admin:report:decide',
  'POST /reports/:reportId/decision': 'admin:report:decide',
  'GET /users/:userId/sanctions': 'admin:user:read',
  'GET /users/:userId/earlier-accounts': 'admin:user:read',
  'GET /member-feedback': 'admin:feedback:read',
  'GET /product-metrics': 'admin:metrics:read',
  'GET /promotion-links': 'admin:metrics:read',
  'POST /promotion-links': 'admin:promotion-link:write',
  'POST /promotion-links/:linkId/end': 'admin:promotion-link:write',
  'GET /member-feedback/notes': 'admin:feedback:note-review',
  'POST /member-feedback/notes/:noteId/delete': 'admin:feedback:note-review',
  'POST /users/:userId/nickname/enforce': 'admin:user:nickname-enforce+reauth',
  'POST /users/:userId/restricted-withdrawal': 'admin:sanction:decide+reauth',
  'POST /sanctions': 'admin:sanction:decide',
  'POST /sanctions/:sanctionId/revoke': 'admin:sanction:decide+reauth',
  'POST /sanctions/:sanctionId/replace': 'admin:sanction:decide+reauth',
  'POST /content-measures/:measureId/restore': 'admin:sanction:decide',
  'POST /users/lookup': 'admin:user:read',
  'POST /users/code-mail-lookup': 'admin:user:read',
  'GET /users/auth-events/daily': 'admin:user:read',
  'GET /users/auth-events': 'admin:user:read',
  'GET /users/signup-funnel': 'admin:user:read',
  'GET /users/:userId': 'admin:user:read',
  'POST /users/:userId/sessions/end': 'admin:user:session-end',
  'POST /users/:userId/academic-grants': 'admin:user:academic-grant+reauth',
  'GET /notices': 'admin:notice:edit|admin:notice:publish',
  'POST /notices': 'admin:notice:edit',
  'GET /notices/:noticeId': 'admin:notice:edit|admin:notice:publish',
  'PUT /notices/:noticeId': 'admin:notice:edit',
  'POST /notices/:noticeId/discard': 'admin:notice:edit',
  'POST /notices/:noticeId/publish': 'admin:notice:publish+reauth',
  'POST /notices/:noticeId/cancel-schedule': 'admin:notice:publish+reauth',
  'PUT /notices/:noticeId/published': 'admin:notice:publish+reauth',
  'POST /notices/:noticeId/withdraw': 'admin:notice:publish+reauth',
  'GET /faq/articles': 'admin:faq:edit|admin:faq:publish',
  'POST /faq/articles': 'admin:faq:edit',
  'GET /faq/articles/:articleId': 'admin:faq:edit|admin:faq:publish',
  'PUT /faq/articles/:articleId': 'admin:faq:edit',
  'PUT /faq/articles/:articleId/published': 'admin:faq:publish+reauth',
  'POST /faq/articles/:articleId/publication': 'admin:faq:publish+reauth',
  'GET /faq/inquiry-stats': 'admin:faq:edit',
  'GET /moderation/terms': 'admin:moderation:term-write',
  'POST /moderation/terms': 'admin:moderation:term-write+reauth',
  'PUT /moderation/terms/:termId': 'admin:moderation:term-write+reauth',
  'GET /moderation/nickname-reviews': 'admin:moderation:nickname-review',
  'POST /moderation/nickname-reviews/recheck': 'admin:moderation:nickname-review',
  'POST /moderation/nickname-reviews/:itemId/dismiss': 'admin:moderation:nickname-review',
  'GET /operations/overview': 'admin:operations:read',
  'POST /retention/lookups/identities': 'admin:restricted:retained-vault-read+reauth',
  'POST /retention/lookups/vault-objects': 'admin:restricted:retained-vault-read+reauth',
  'GET /retention/requests':
    'admin:restricted:retained-vault-read|admin:restricted:retention-hold|admin:retention:approve',
  'POST /retention/requests': 'admin:restricted:retained-vault-read+reauth',
  'GET /retention/requests/:requestId':
    'admin:restricted:retained-vault-read|admin:restricted:retention-hold|admin:retention:approve',
  'POST /retention/requests/:requestId/approve': 'admin:retention:approve+reauth',
  'POST /retention/requests/:requestId/reject': 'admin:retention:approve+reauth',
  'POST /retention/requests/:requestId/cancel': 'admin:restricted:retained-vault-read+reauth',
  'POST /retention/requests/:requestId/open': 'admin:restricted:retained-vault-read+reauth',
  'GET /retention/holds': 'admin:restricted:retention-hold|admin:retention:approve',
  'GET /retention/holds/:retentionCaseId':
    'admin:restricted:retention-hold|admin:retention:approve',
};

/** The routes a restricted permission opens: retained personal data only (OA-R11). */
const RESTRICTED_ROUTES = [
  'GET /retention/holds',
  'GET /retention/holds/:retentionCaseId',
  'GET /retention/requests',
  'GET /retention/requests/:requestId',
  'POST /retention/lookups/identities',
  'POST /retention/lookups/vault-objects',
  'POST /retention/requests',
  'POST /retention/requests/:requestId/cancel',
  'POST /retention/requests/:requestId/open',
];

interface RouteEntry {
  readonly key: string;
  readonly access: RouteAccess | undefined;
}

function isDynamicModule(value: unknown): value is DynamicModule {
  return typeof value === 'object' && value !== null && 'module' in value;
}

function collectControllers(root: Type | DynamicModule, seen = new Set<unknown>()): Type[] {
  const moduleClass = isDynamicModule(root) ? root.module : root;
  const key = isDynamicModule(root) ? root : moduleClass;
  if (seen.has(key)) {
    return [];
  }
  seen.add(key);
  const read = (name: string) =>
    [
      ...((Reflect.getMetadata(name, moduleClass) as unknown[] | undefined) ?? []),
      ...(isDynamicModule(root)
        ? ((root as unknown as Record<string, unknown[]>)[name] ?? [])
        : []),
    ] as unknown[];
  const controllers = read(MODULE_METADATA.CONTROLLERS) as Type[];
  const imports = read(MODULE_METADATA.IMPORTS) as (Type | DynamicModule)[];
  return [...controllers, ...imports.flatMap((child) => collectControllers(child, seen))];
}

function joinPath(...parts: (string | undefined)[]): string {
  const joined = parts
    .flatMap((part) => (part ?? '').split('/'))
    .filter((segment) => segment !== '')
    .join('/');
  return `/${joined}`;
}

function routesOf(controller: Type): RouteEntry[] {
  const base = Reflect.getMetadata(PATH_METADATA, controller) as string | undefined;
  const classAccess = Reflect.getMetadata(ROUTE_ACCESS_METADATA, controller) as
    RouteAccess | undefined;
  const prototype = controller.prototype as Record<string, unknown>;
  return Object.getOwnPropertyNames(prototype)
    .filter((name) => name !== 'constructor' && typeof prototype[name] === 'function')
    .flatMap((name) => {
      const handler = prototype[name] as object;
      const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
      if (method === undefined) {
        return [];
      }
      const path = Reflect.getMetadata(PATH_METADATA, handler) as string | undefined;
      const access =
        (Reflect.getMetadata(ROUTE_ACCESS_METADATA, handler) as RouteAccess | undefined) ??
        classAccess;
      return [{ key: `${RequestMethod[method]} ${joinPath(base, path)}`, access }];
    });
}

function backofficeRoutes(): RouteEntry[] {
  const settings = loadBackofficeSettings({
    NODE_ENV: 'test',
    BACKOFFICE_DATABASE_URL: 'postgresql://route-table:unused@127.0.0.1:1/unused',
    BACKOFFICE_RETENTION_DATABASE_URL:
      'postgresql://route-table-retention:unused@127.0.0.1:1/unused',
    BACKOFFICE_TOTP_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  });
  const module = BackofficeAppModule.register({
    settings,
    clock: new SystemClock(),
    logger: new BackofficeLogger('error'),
  });
  return [...new Set(collectControllers(module))].flatMap(routesOf);
}

describe('backoffice route access table', () => {
  const routes = backofficeRoutes();

  it('gives every route an access rule (a route without one is refused at runtime)', () => {
    expect(routes.filter((route) => route.access === undefined).map((route) => route.key)).toEqual(
      [],
    );
  });

  it('matches the expected table route for route', () => {
    const actual = Object.fromEntries(
      routes.map((route) => [route.key, describeRouteAccess(route.access)]),
    );
    expect(actual).toEqual(EXPECTED_ROUTE_ACCESS);
    expect(routes).toHaveLength(Object.keys(EXPECTED_ROUTE_ACCESS).length);
  });

  it('accepts only contract permissions', () => {
    const permissions = routes.flatMap((route) =>
      route.access?.kind === 'permission' ? route.access.anyOf : [],
    );
    for (const permission of permissions) {
      expect(BACKOFFICE_PERMISSIONS).toContain(permission);
    }
  });

  it('opens a restricted permission on the retained data routes alone, each with a re-authentication but the four reads', () => {
    const restricted = routes.filter(
      ({ access }) =>
        access?.kind === 'permission' &&
        access.anyOf.some((permission) => permission.startsWith('admin:restricted:')),
    );
    expect(restricted.map((route) => route.key).sort()).toEqual(RESTRICTED_ROUTES);
    expect(
      restricted
        .filter((route) => !describeRouteAccess(route.access).endsWith('+reauth'))
        .map((route) => route.key)
        .sort(),
    ).toEqual([
      'GET /retention/holds',
      'GET /retention/holds/:retentionCaseId',
      'GET /retention/requests',
      'GET /retention/requests/:requestId',
    ]);
  });

  it('asks for a passkey re-authentication on a password change and a reset code (OA-R4, OA-R13)', () => {
    const access = new Map(routes.map((route) => [route.key, route.access]));
    for (const key of ['POST /auth/password', 'POST /accounts/:accountId/password-reset']) {
      expect(describeRouteAccess(access.get(key)), key).toMatch(/\+reauth$/u);
    }
  });

  it('asks for a passkey re-authentication on approval, role requests and deactivation', () => {
    for (const key of [
      'POST /access/requests',
      'POST /access/requests/:requestId/approve',
      'POST /access/requests/:requestId/reject',
      'POST /accounts/:accountId/deactivate',
    ]) {
      expect(EXPECTED_ROUTE_ACCESS[key], key).toMatch(/\+reauth$/u);
    }
  });
});
