import { describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RequestMethod } from '@nestjs/common';
import ts from 'typescript';

vi.mock('@repo/database/sql', () => {
  const typedSqlFactory = vi.fn(() => ({}));
  return {
    acquireTransactionAdvisoryLock: typedSqlFactory,
    claimChatRealtimeOutboxEvents: typedSqlFactory,
    claimNotificationMailOutboxEvents: typedSqlFactory,
    claimNotificationOutboxEvents: typedSqlFactory,
    claimRetentionArchiveJobs: typedSqlFactory,
    disposeDetachedRetainedIdentityArchiveJobs: typedSqlFactory,
    disposeDueRetainedIdentities: typedSqlFactory,
    disposeDueRetainedVaultObjects: typedSqlFactory,
    disposeDueRetentionAccessLogs: typedSqlFactory,
    disposeOldDataDisposalRecords: typedSqlFactory,
    disposeOrphanRetentionCases: typedSqlFactory,
    findChatRealtimeOutboxRecipients: typedSqlFactory,
    findChatRealtimeReplayCursor: typedSqlFactory,
    findChatRealtimeReplayEvents: typedSqlFactory,
    findOldestOrphanRetentionCase: typedSqlFactory,
    getActiveLoginLock: typedSqlFactory,
    getActiveVerificationRecord: typedSqlFactory,
    getCurrentTimestamp: typedSqlFactory,
    getDatabaseReadiness: typedSqlFactory,
    getVerificationBackstopRetryAfterSeconds: typedSqlFactory,
    getVerificationRetryAfterSeconds: typedSqlFactory,
    lockActiveMatchRow: typedSqlFactory,
    lockMatchRequestRow: typedSqlFactory,
    lockOrphanRetentionCases: typedSqlFactory,
    lockRetainedIdentityRow: typedSqlFactory,
    lockRetainedVaultObjectRow: typedSqlFactory,
    lockRetentionCaseRow: typedSqlFactory,
    pruneExpiredAuthSessions: typedSqlFactory,
    pruneExpiredChatRealtimeOutboxEvents: typedSqlFactory,
    pruneExpiredVerificationCodes: typedSqlFactory,
    pruneOldAuthSecurityEvents: typedSqlFactory,
    pruneOldAuthVerificationMails: typedSqlFactory,
    pruneOldLoginAttempts: typedSqlFactory,
    pruneOldVerificationCodeRequestLogs: typedSqlFactory,
    recordLoginFailure: typedSqlFactory,
    recordVerificationCodeFailure: typedSqlFactory,
  };
});

import {
  AuthController,
  AUTH_ACCESS_METADATA_KEY,
  AUTH_RECONSENT_ALLOWED_METADATA_KEY,
  AUTH_REQUIRED_CAPABILITIES_METADATA_KEY,
  AUTH_RESTRICTED_ACCOUNT_ALLOWED_METADATA_KEY,
  AUTH_SYNTHETIC_ACCOUNT_ALLOWED_METADATA_KEY,
  expectedRoutes,
  reconsentAllowedRoutes,
  restrictedAccountAllowedRoutes,
  syntheticAccountAllowedRoutes,
  type AccessMode,
  type ExpectedRoute,
} from './auth-access-route-matrix.fixture.js';

const NEST_CONTROLLER_PATH_METADATA = 'path';
const NEST_ROUTE_PATH_METADATA = 'path';
const NEST_ROUTE_METHOD_METADATA = 'method';

function normalizePath(basePath: string, routePath: string | string[] | undefined) {
  const route = Array.isArray(routePath) ? routePath.join('|') : (routePath ?? '');
  return [basePath, route]
    .map((segment) => segment.replace(/^\/+|\/+$/g, ''))
    .filter((segment) => segment.length > 0)
    .join('/')
    .replace(/\/+/g, '/');
}

function getActualRoutes(controllers: Array<ExpectedRoute['controller']>) {
  return controllers.flatMap((controller) => {
    const basePath = Reflect.getMetadata(NEST_CONTROLLER_PATH_METADATA, controller) as string;
    const prototype = getControllerPrototype(controller);
    return Object.getOwnPropertyNames(prototype)
      .filter((handler) => handler !== 'constructor')
      .map((handler) => {
        const methodRef = prototype[handler];
        if (!methodRef) {
          return null;
        }
        const method = Reflect.getMetadata(NEST_ROUTE_METHOD_METADATA, methodRef) as
          RequestMethod | undefined;
        const path = Reflect.getMetadata(NEST_ROUTE_PATH_METADATA, methodRef) as
          string | string[] | undefined;

        if (method === undefined) {
          return null;
        }

        return {
          controller,
          handler,
          method,
          path: normalizePath(basePath, path),
        };
      })
      .filter((route): route is NonNullable<typeof route> => route !== null);
  });
}

function resolveAccess(
  controller: ExpectedRoute['controller'],
  handler: string,
): AccessMode | null {
  const methodRef = getRouteHandler(controller, handler);
  return (
    (Reflect.getMetadata(AUTH_ACCESS_METADATA_KEY, methodRef) as AccessMode | undefined) ??
    (Reflect.getMetadata(AUTH_ACCESS_METADATA_KEY, controller) as AccessMode | undefined) ??
    null
  );
}

function resolveCapabilities(controller: ExpectedRoute['controller'], handler: string) {
  const methodRef = getRouteHandler(controller, handler);
  return [
    ...((Reflect.getMetadata(AUTH_REQUIRED_CAPABILITIES_METADATA_KEY, controller) as
      string[] | undefined) ?? []),
    ...((Reflect.getMetadata(AUTH_REQUIRED_CAPABILITIES_METADATA_KEY, methodRef) as
      string[] | undefined) ?? []),
  ];
}

function allowsPendingReconsent(controller: ExpectedRoute['controller'], handler: string) {
  return hasRouteMark(AUTH_RECONSENT_ALLOWED_METADATA_KEY, controller, handler);
}

function allowsSyntheticAccount(controller: ExpectedRoute['controller'], handler: string) {
  return hasRouteMark(AUTH_SYNTHETIC_ACCOUNT_ALLOWED_METADATA_KEY, controller, handler);
}

function allowsRestrictedAccount(controller: ExpectedRoute['controller'], handler: string) {
  return hasRouteMark(AUTH_RESTRICTED_ACCOUNT_ALLOWED_METADATA_KEY, controller, handler);
}

// The guard reads a mark from the handler first, then the class (Reflector.getAllAndOverride).
function hasRouteMark(key: string, controller: ExpectedRoute['controller'], handler: string) {
  const methodRef = getRouteHandler(controller, handler);
  return (
    ((Reflect.getMetadata(key, methodRef) as boolean | undefined) ??
      (Reflect.getMetadata(key, controller) as boolean | undefined)) === true
  );
}

function productionFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === 'generated') return [];
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return productionFiles(path);
    return entry.isFile() && path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
  });
}

// Names of the classes that carry Nest's @Controller decorator in the API source, so a controller left out of the
// matrix fails here instead of escaping every route assertion below.
function sourceControllerNames(): string[] {
  return productionFiles(join(process.cwd(), 'src')).flatMap((path) => {
    const file = ts.createSourceFile(
      path,
      readFileSync(path, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    );
    const names: string[] = [];
    file.forEachChild((node) => {
      if (!ts.isClassDeclaration(node) || !node.name) return;
      const isController = (ts.getDecorators(node) ?? []).some(
        (decorator) =>
          ts.isCallExpression(decorator.expression) &&
          ts.isIdentifier(decorator.expression.expression) &&
          decorator.expression.expression.text === 'Controller',
      );
      if (isController) names.push(node.name.text);
    });
    return names;
  });
}

function getControllerPrototype(controller: ExpectedRoute['controller']) {
  return controller.prototype as unknown as Record<string, object | undefined>;
}

function getRouteHandler(controller: ExpectedRoute['controller'], handler: string): object {
  const methodRef = getControllerPrototype(controller)[handler];
  if (!methodRef) {
    throw new Error(`Expected route handler ${controller.name}.${handler}`);
  }
  return methodRef;
}

describe('Auth access route matrix', () => {
  it('matrix는 API source의 @Controller class를 모두 담는다', () => {
    const sourceControllers = sourceControllerNames().sort();
    expect(sourceControllers.length).toBeGreaterThan(0);
    expect([...new Set(expectedRoutes.map((route) => route.controller.name))].sort()).toEqual(
      sourceControllers,
    );
  });

  it('모든 HTTP route는 public/optional/protected matrix에 고정된다', () => {
    const controllers = [...new Set(expectedRoutes.map((route) => route.controller))];
    const actualRoutes = getActualRoutes(controllers);

    expect(
      actualRoutes.map((route) => `${route.method} ${route.path}#${route.handler}`).sort(),
    ).toEqual(
      expectedRoutes.map((route) => `${route.method} ${route.path}#${route.handler}`).sort(),
    );

    for (const route of expectedRoutes) {
      expect(resolveAccess(route.controller, route.handler)).toBe(route.access);
      expect(resolveCapabilities(route.controller, route.handler)).toEqual(
        route.capabilities ?? [],
      );
    }
  });

  it('AuthController는 class-level public 없이 모든 route에 access mode를 직접 선언한다', () => {
    expect(Reflect.getOwnMetadata(AUTH_ACCESS_METADATA_KEY, AuthController)).toBeUndefined();

    const authRoutes = getActualRoutes([AuthController]);
    for (const route of authRoutes) {
      const handler = getRouteHandler(AuthController, route.handler);
      expect(Reflect.getOwnMetadata(AUTH_ACCESS_METADATA_KEY, handler)).toBeDefined();
    }
  });

  it('재동의를 빚진 회원이 session으로 닿는 route는 정한 허용 목록뿐이다', () => {
    const methodName = (method: RequestMethod) => RequestMethod[method];
    const allowed = expectedRoutes
      .filter((route) => route.access !== 'public')
      .filter((route) => allowsPendingReconsent(route.controller, route.handler))
      .map((route) => `${methodName(route.method)} ${route.path}`)
      .sort();

    expect(allowed).toEqual([...reconsentAllowedRoutes].sort());
    // The mark on a public route would mean nothing: those routes never resolve a session.
    expect(
      expectedRoutes
        .filter((route) => route.access === 'public')
        .filter((route) => allowsPendingReconsent(route.controller, route.handler)),
    ).toEqual([]);
  });

  it('이용이 정지된 회원이 session으로 닿는 route는 정한 허용 목록뿐이다', () => {
    const allowed = expectedRoutes
      .filter((route) => route.access !== 'public')
      .filter((route) => allowsRestrictedAccount(route.controller, route.handler))
      .map((route) => `${RequestMethod[route.method]} ${route.path}`)
      .sort();

    expect(allowed).toEqual([...restrictedAccountAllowedRoutes].sort());
    // The mark on a public route would mean nothing: those routes never resolve a session.
    expect(
      expectedRoutes
        .filter((route) => route.access === 'public')
        .filter((route) => allowsRestrictedAccount(route.controller, route.handler)),
    ).toEqual([]);
    // A class mark would open every route added to that controller later.
    for (const controller of new Set(expectedRoutes.map((route) => route.controller))) {
      expect(
        Reflect.getOwnMetadata(AUTH_RESTRICTED_ACCOUNT_ALLOWED_METADATA_KEY, controller),
        controller.name,
      ).toBeUndefined();
    }
  });

  it('합성 계정이 session으로 닿는 route는 정한 허용 목록뿐이다', () => {
    const methodName = (method: RequestMethod) => RequestMethod[method];
    const allowed = expectedRoutes
      .filter((route) => route.access !== 'public')
      .filter((route) => allowsSyntheticAccount(route.controller, route.handler))
      .map((route) => `${methodName(route.method)} ${route.path}`)
      .sort();

    expect(allowed).toEqual([...syntheticAccountAllowedRoutes].sort());
    // The mark on a public route would mean nothing: those routes never resolve a session.
    expect(
      expectedRoutes
        .filter((route) => route.access === 'public')
        .filter((route) => allowsSyntheticAccount(route.controller, route.handler)),
    ).toEqual([]);
  });
});
