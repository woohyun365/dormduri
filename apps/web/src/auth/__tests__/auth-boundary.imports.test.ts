import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, posix } from 'node:path';
import { describe, expect, it } from 'vitest';

const webSrc = join(process.cwd(), 'src');
const readmePath = join(webSrc, 'auth', 'README.md');
const boundaryTestPath = join(webSrc, 'auth', '__tests__', 'auth-boundary.imports.test.ts');
const authApiFacadePath = join(webSrc, 'auth', 'api', 'index.ts');
const authBffFacadePath = join(webSrc, 'app', 'api', '_bff', 'auth', 'index.ts');
const authServerFacadePath = join(webSrc, 'auth', 'server', 'index.ts');

// The hooks root barrel exists and must not re-export the auth-owned session and redirect hooks.
const hooksRootBarrel = {
  path: 'hooks/index.ts',
  forbiddenSymbols: ['useCurrentUser', 'useRedirectIfAuthenticated', 'useCountdown'],
} as const;

// A facade lists every name it exports: the exact lists keep the BFF forwarding trust boundary and the server read
// boundary from growing a new export, whatever its name or export form.
const authBffFacadeExports = [
  'buildJsonResponse',
  'clearAuthCookie',
  'clearVerificationGrantCookie',
  'createAuthenticatedForwardPostHandler',
  'createStrictForwardPostHandler',
  'forwardAuthRequest',
  'getAuthRenewalTokenCookie',
  'getAuthTokenCookie',
  'getForwardHeaders',
  'getVerificationGrantCookie',
  'parseStrictJsonRequest',
  'pickAuthMutationResponseBody',
  'recordAuthMutationRequestInspection',
  'resolveBrowserSession',
  'setAuthTransportCookies',
  'setVerificationGrantCookie',
] as const;

// The shared upstream core forwards whatever method and headers it gets, so only the two forward helpers that check
// the method and filter headers before it may call it.
const bffUpstreamCoreName = 'sendBffUpstreamRequest';
const bffUpstreamCoreCallers = [
  'app/api/_bff/auth/auth-forward.ts',
  'app/api/_bff/forward.ts',
] as const;

const authServerFacadeExports = [
  'readServerSession',
  'readServerSessionFromRequest',
  'ServerSessionResolution',
] as const;

const authOwnedProfileForbiddenPatterns = [
  '@/main/model/profile',
  'UserProfile',
  'toUserProfile',
  'to-user-profile',
] as const;

// The lifestyle contract sits in @repo/profile-contract with the campus and college contracts auth uses, so the module
// path no longer marks it: every name the lifestyle module exports stands in for that path.
const lifestyleContractDirectory = join(
  process.cwd(),
  '..',
  '..',
  'packages',
  'profile',
  'contract',
  'src',
  'lifestyle',
);

const appRouterEntrypoints = [
  'app/api/auth/change-password/route.ts',
  'app/api/auth/delete-account/route.ts',
  'app/api/auth/dev-users/route.ts',
  'app/api/auth/login/route.ts',
  'app/api/auth/logout/route.ts',
  'app/api/auth/renew-session/route.ts',
  'app/api/auth/reset-password/route.ts',
  'app/api/auth/send-reset-code/route.ts',
  'app/api/auth/send-signup-code/route.ts',
  'app/api/auth/session/resolve/route.ts',
  'app/api/auth/sessions/route.ts',
  'app/api/auth/sessions/[sessionId]/route.ts',
  'app/api/auth/signup/route.ts',
  'app/api/auth/signup/validate-nickname/route.ts',
  'app/api/auth/verify-email-code/route.ts',
  'app/api/auth/verify-reset-code/route.ts',
  'app/login/page.tsx',
  'app/signup/page.tsx',
  'app/password-reset/page.tsx',
  'app/reconsent/page.tsx',
  'app/account/page.tsx',
  'app/account/password/page.tsx',
  'app/account/devices/page.tsx',
  'app/account/delete/page.tsx',
] as const;

const appRouterFlowPageImports = [
  {
    sourcePath: 'app/login/page.tsx',
    importPath: '@/auth/flows/login/LoginPageClient',
  },
  {
    sourcePath: 'app/signup/page.tsx',
    importPath: '@/auth/flows/signup/SignupPageClient',
  },
  {
    sourcePath: 'app/password-reset/page.tsx',
    importPath: '@/auth/flows/password-reset/PasswordResetPageClient',
  },
  {
    sourcePath: 'app/reconsent/page.tsx',
    importPath: '@/auth/flows/reconsent/ReconsentPageClient',
  },
  {
    sourcePath: 'app/account/page.tsx',
    importPath: '@/auth/flows/account-arrival/AccountArrivalPageClient',
  },
  {
    sourcePath: 'app/account/password/page.tsx',
    importPath: '@/auth/flows/account-password/AccountPasswordPageClient',
  },
  {
    sourcePath: 'app/account/devices/page.tsx',
    importPath: '@/auth/flows/account-devices/AccountDevicesPageClient',
  },
  {
    sourcePath: 'app/account/delete/page.tsx',
    importPath: '@/auth/flows/account-delete/AccountDeletePageClient',
  },
] as const;

const importStatementPatterns = [
  /\bimport\s+(?:type\s+)?(?:[^'";]*?\s+from\s*)?['"]([^'"]+)['"]/g,
  /\bexport\s+(?:type\s+)?[^'";]*?\s+from\s*['"]([^'"]+)['"]/g,
  /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
] as const;

function pathExists(relativePath: string): boolean {
  return existsSync(join(webSrc, relativePath));
}

// Names from `export { … } from` and `export type { … } from` lists. Any other export statement (a wildcard, a
// declaration, a default) comes back as itself so the exact list comparison fails on it.
function readFacadeExportNames(source: string): string[] {
  return Array.from(source.matchAll(/^export\b[^;]*;/gmu), ([statement]) =>
    statement.replace(/\s+/gu, ' '),
  )
    .flatMap((statement) => {
      const list = /^export (?:type )?\{([^}]*)\} from '[^']+';$/u.exec(statement)?.[1];
      if (list === undefined) return [statement];
      return list
        .split(',')
        .map((entry) => entry.trim().replace(/^type /u, ''))
        .filter((entry) => entry.length > 0)
        .map((entry) => entry.split(' as ').at(-1)!.trim());
    })
    .sort();
}

function readAuthReadme(): string {
  return readFileSync(readmePath, 'utf8');
}

function listSourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolutePath = join(directory, entry.name);
    if (entry.isDirectory()) {
      return listSourceFiles(absolutePath);
    }

    if (!entry.isFile() || !/\.tsx?$/.test(entry.name)) {
      return [];
    }

    return [absolutePath];
  });
}

function readLifestyleContractExportNames(): string[] {
  return readdirSync(lifestyleContractDirectory)
    .filter((fileName) => fileName.endsWith('.ts'))
    .flatMap((fileName) =>
      Array.from(
        readFileSync(join(lifestyleContractDirectory, fileName), 'utf8').matchAll(
          /^export (?:const|function|type|interface|enum|class) (\w+)/gmu,
        ),
        (match) => match[1],
      ),
    )
    .filter((name): name is string => name !== undefined);
}

function toRelativeSourcePath(sourcePath: string): string {
  return sourcePath.replace(`${webSrc}/`, '');
}

function getImportSpecifiers(source: string): string[] {
  return importStatementPatterns.flatMap((pattern) =>
    Array.from(source.matchAll(pattern), (match) => match[1]).filter(
      (importPath): importPath is string => importPath !== undefined,
    ),
  );
}

function getSourceFileImports(sourcePath: string): string[] {
  return getImportSpecifiers(readFileSync(sourcePath, 'utf8'));
}

function isAuthBoundarySource(relativePath: string): boolean {
  return relativePath.startsWith('auth/');
}

function isAppAuthRouteAdapter(relativePath: string): boolean {
  return relativePath.startsWith('app/api/auth/') && relativePath.endsWith('/route.ts');
}

function isAllowedAppRouterFlowPageImport(relativePath: string, importPath: string): boolean {
  return appRouterFlowPageImports.some(
    (allowedImport) =>
      allowedImport.sourcePath === relativePath && allowedImport.importPath === importPath,
  );
}

function isAuthFlowImport(importPath: string): boolean {
  return importPath.startsWith('@/auth/flows/');
}

function isAuthFlowPrivateImport(importPath: string): boolean {
  return /^@\/auth\/flows\/[^/]+\/(?:components|hooks|model)(?:\/|$)/.test(importPath);
}

function isAuthBffSource(relativePath: string): boolean {
  return relativePath.startsWith('app/api/_bff/auth/');
}

function resolveImportTarget(relativePath: string, importPath: string): string {
  return importPath.startsWith('.')
    ? `@/${posix.join(posix.dirname(relativePath), importPath)}`
    : importPath;
}

function isAuthBffImport(target: string): boolean {
  return target === '@/app/api/_bff/auth' || target.startsWith('@/app/api/_bff/auth/');
}

function isAuthServerPrivateImport(importPath: string): boolean {
  return importPath.startsWith('@/auth/server/');
}

function isForbiddenPrivateAuthImport(relativePath: string, importPath: string): boolean {
  const target = resolveImportTarget(relativePath, importPath);
  if (isAuthBffImport(target)) {
    if (isAuthBffSource(relativePath)) {
      return false;
    }
    return !isAppAuthRouteAdapter(relativePath) || target !== '@/app/api/_bff/auth';
  }

  if (isAuthBoundarySource(relativePath)) {
    return false;
  }

  if (isAuthServerPrivateImport(importPath)) {
    return true;
  }

  if (isAuthFlowPrivateImport(importPath)) {
    return true;
  }

  if (isAuthFlowImport(importPath)) {
    return !isAllowedAppRouterFlowPageImport(relativePath, importPath);
  }

  return false;
}

describe('web auth final boundary guard', () => {
  it('documents final ownership, public/private imports, App Router exceptions, and close readiness', () => {
    expect(existsSync(readmePath)).toBe(true);

    const readme = readAuthReadme();

    expect(readme).toContain('Web Auth Boundary');
    expect(readme).toContain('Final directory contract');
    expect(readme).toContain('Ownership');
    expect(readme).toContain('Public/private import rule');
    expect(readme).toContain('App Router exception');
    expect(readme).toContain('Removed compatibility surfaces');
    expect(readme).toContain('Close readiness and follow-ups');
    expect(readme).toContain('@/auth/api');
    expect(readme).toContain('without requiring a live API/DB');
  });

  it('keeps auth hooks out of the hooks root barrel', () => {
    const barrelPath = join(webSrc, hooksRootBarrel.path);
    expect(existsSync(barrelPath), `${hooksRootBarrel.path} should exist`).toBe(true);

    const source = readFileSync(barrelPath, 'utf8');

    for (const forbiddenSymbol of hooksRootBarrel.forbiddenSymbols) {
      expect(
        source,
        `${hooksRootBarrel.path} should not re-export ${forbiddenSymbol}`,
      ).not.toContain(forbiddenSymbol);
    }
  });

  it('lets only auth route adapters import the auth BFF facade and blocks non-auth deep imports of flow internals', () => {
    const filesWithForbiddenPrivateImports = listSourceFiles(webSrc)
      .filter((sourcePath) => sourcePath !== boundaryTestPath)
      .map((sourcePath) => {
        const relativePath = toRelativeSourcePath(sourcePath);

        return {
          sourcePath: relativePath,
          imports: getSourceFileImports(sourcePath).filter((importPath) =>
            isForbiddenPrivateAuthImport(relativePath, importPath),
          ),
        };
      })
      .filter((sourceFile) => sourceFile.imports.length > 0);

    expect(filesWithForbiddenPrivateImports).toEqual([]);
  });

  it('lets only the two BFF forward helpers call the shared upstream core', () => {
    const coreCallers = listSourceFiles(webSrc)
      .filter((sourcePath) => sourcePath !== boundaryTestPath)
      .filter((sourcePath) => readFileSync(sourcePath, 'utf8').includes(bffUpstreamCoreName))
      .map(toRelativeSourcePath)
      .sort();

    expect(coreCallers).toEqual([...bffUpstreamCoreCallers]);
  });

  it('keeps auth facades explicit and excludes private transport result types', () => {
    const apiFacade = readFileSync(authApiFacadePath, 'utf8');
    const bffFacade = readFileSync(authBffFacadePath, 'utf8');
    const serverFacade = readFileSync(authServerFacadePath, 'utf8');

    expect(apiFacade).not.toContain('AuthCodeRequestResult');
    expect(readFacadeExportNames(bffFacade)).toEqual([...authBffFacadeExports].sort());
    expect(readFacadeExportNames(serverFacade)).toEqual([...authServerFacadeExports].sort());
    expect(serverFacade).not.toContain('accessToken');
  });

  it('keeps auth session identity separated from profile/main view models', () => {
    expect(pathExists('auth/hooks/useAuthSession.ts')).toBe(true);
    const lifestyleNames = readLifestyleContractExportNames();
    expect(lifestyleNames).toEqual(
      expect.arrayContaining([
        'lifestyleSchema',
        'roommateConditionSchema',
        'Bedtime',
        'isSeasonProfileComplete',
      ]),
    );
    const lifestyleNamePattern = new RegExp(`\\b(?:${lifestyleNames.join('|')})\\b`, 'u');

    const filesWithProfileOwnedSource = listSourceFiles(join(webSrc, 'auth'))
      .filter((sourcePath) => sourcePath !== boundaryTestPath)
      .filter((sourcePath) => {
        const source = readFileSync(sourcePath, 'utf8');
        return (
          authOwnedProfileForbiddenPatterns.some((pattern) => source.includes(pattern)) ||
          lifestyleNamePattern.test(source)
        );
      })
      .map(toRelativeSourcePath);

    expect(filesWithProfileOwnedSource).toEqual([]);
  });

  it('keeps framework entrypoints under app while documenting them as thin adapters', () => {
    for (const relativePath of appRouterEntrypoints) {
      expect(
        pathExists(relativePath),
        `${relativePath} should remain an App Router entrypoint`,
      ).toBe(true);
    }

    for (const allowedImport of appRouterFlowPageImports) {
      expect(readFileSync(join(webSrc, allowedImport.sourcePath), 'utf8')).toContain(
        allowedImport.importPath,
      );
    }

    const readme = readAuthReadme();

    expect(readme).toContain('app/api/auth/<route>/route.ts');
    expect(readme).toContain('app/login/page.tsx');
    expect(readme).toContain('app/signup/page.tsx');
    expect(readme).toContain('app/password-reset/page.tsx');
    expect(readme).toContain('app/reconsent/page.tsx');
    expect(readme).toContain('app/account/page.tsx');
    expect(readme).toContain('app/account/{password,devices,delete}/page.tsx');
    expect(readme).toContain('thin');
  });
});
