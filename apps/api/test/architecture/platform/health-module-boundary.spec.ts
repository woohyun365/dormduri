import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HealthController } from '../../../src/health/health.controller.js';
import { importedPaths, readManifest } from '../contexts/context-graph.support.js';
import { expectedRoutes } from '../security/auth-access-route-matrix.fixture.js';

const apiRoot = process.cwd();
const healthModulePath = join(apiRoot, 'src/health/health.module.ts');

function crossSliceImports(source: string) {
  return importedPaths(readManifest(apiRoot), 'src/health/health.module.ts', source)
    .map((path) => posix.relative('src/health', path))
    .filter((path) => path.startsWith('../'))
    .sort();
}

describe('API runtime health boundary', () => {
  it('limits health routes to public liveness and readiness', () => {
    const healthRoutes = expectedRoutes
      .filter(({ controller }) => controller === HealthController)
      .map(({ access, handler, path }) => ({ access, handler, path }));

    expect(healthRoutes).toEqual([
      { access: 'public', handler: 'getLiveness', path: 'health' },
      { access: 'public', handler: 'getLive', path: 'health/live' },
      { access: 'public', handler: 'getReadiness', path: 'health/ready' },
    ]);
  });

  it('keeps the runtime probe module independent from product domains', () => {
    expect(crossSliceImports(readFileSync(healthModulePath, 'utf8'))).toEqual([
      '../platform/database/prisma.module.js',
      '../platform/observability/logging/app-logger.module.js',
      '../platform/observability/metrics/domain-metric-definitions.module.js',
    ]);
  });

  it.each([
    "import { AuthModule } from '#user/auth/auth.module.js';",
    "import { AuthModule } from '../auth/auth.module.js';",
  ])('sees an import of a product domain in either form: %s', (source) => {
    expect(crossSliceImports(source)).toEqual(['../auth/auth.module.js']);
  });
});
