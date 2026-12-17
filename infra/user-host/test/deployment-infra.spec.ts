import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = resolve(import.meta.dirname, '../../..');
// The API + nginx runtime candidate that the API rehearsals (stress, full-stack) compose. It is not a deploy input.
const rehearsalRoot = join(repoRoot, 'infra/rehearsal');

const requiredFiles = [
  'infra/user-host/README.md',
  'infra/user-host/api/.env.api.example',
  'infra/user-host/api/.env.api.lightsail.example',
  'infra/user-host/api/.env.api.migration.example',
  'infra/rehearsal/.env.compose.example',
  'apps/api/docker/Dockerfile',
  'apps/api/docker/env.manifest.json',
  'apps/api/docker/secret-mount.contract.json',
  'apps/api/docker/entrypoint.sh',
  'apps/api/docker/healthcheck.sh',
  'infra/user-host/api/materialize-api-secret-bundle.sh',
  'infra/user-host/api/verify-api-secret-bundle.sh',
  'infra/user-host/api/install-api-secret-bundle.sh',
];

const requiredRehearsalFiles = [
  'compose.api.yml',
  'nginx/nginx.conf',
  'nginx/conf.d/api.conf',
  'nginx/examples/api.tls.conf',
  'nginx/snippets/internal-metrics-allowlist.conf',
  'nginx/snippets/proxy-common.conf',
];

const ingressPolicyEnvNames = [
  'HTTP_CORS_ALLOWED_ORIGINS',
  'REALTIME_ALLOWED_ORIGINS',
  'REALTIME_TRUST_PROXY',
];

const nginxTlsExampleKnobNames = [
  'NGINX_SERVER_NAME',
  'NGINX_HTTPS_PORT',
  'NGINX_TLS_CERT_PATH',
  'NGINX_TLS_KEY_PATH',
];

function readRehearsalFile(relativePath: string): string {
  return readFileSync(join(rehearsalRoot, relativePath), 'utf8');
}

function readRepoFile(relativePath: string): string {
  return readFileSync(join(repoRoot, relativePath), 'utf8');
}

function exactNginxLocations(source: string): string[] {
  return [...source.matchAll(/location\s+=\s+([^\s{]+)\s*\{/gu)]
    .map((match) => match[1])
    .filter((path): path is string => path !== undefined)
    .sort();
}

// Paths of the location blocks that proxy to the API, in file order.
function proxyNginxLocations(source: string): string[] {
  return [...source.matchAll(/location ([^{]+)\{([^}]+)\}/gu)]
    .filter((match) => match[2]?.includes('proxy_pass'))
    .map((match) => match[1]?.trim() ?? '');
}

describe('deployment infra', () => {
  it('keeps the user host deploy files in infra/user-host and the API rehearsal candidate in infra/rehearsal', () => {
    const missingFiles = [
      ...requiredFiles.filter((path) => !existsSync(join(repoRoot, path))),
      ...requiredRehearsalFiles
        .filter((relativePath) => !existsSync(join(rehearsalRoot, relativePath)))
        .map((relativePath) => `infra/rehearsal/${relativePath}`),
    ];

    expect(missingFiles).toEqual([]);
  });

  it('defines api and nginx services without owning a production database service', () => {
    const compose = readRehearsalFile('compose.api.yml');

    expect(compose).toContain('api:');
    expect(compose).toContain('nginx:');
    expect(compose).toContain('dockerfile: apps/api/docker/Dockerfile');
    expect(compose).toContain('context: ../..');
    expect(compose).toContain('expose:');
    expect(compose).toContain("- '4000'");
    expect(compose).toContain('condition: service_healthy');
    expect(compose).not.toMatch(/^\s+(postgres|database|db):\s*$/mu);
    expect(compose).not.toContain('POSTGRES_PASSWORD');
  });

  it('keeps observability network outside the production-neutral base', () => {
    const compose = readRehearsalFile('compose.api.yml');
    const override = readRepoFile('infra/rehearsal/compose.api.runtime.yml');
    const stress = readRepoFile('apps/api/test/stress/docker/compose.stress.yml');

    expect(compose).not.toContain('external: true');
    expect(compose).not.toContain('AUTH_THROTTLE_LIMIT');
    expect(override).toContain('observability:');
    expect(override).toContain('external: true');
    expect(override).toContain('dormduri-observability');
    expect(override).not.toContain('AUTH_THROTTLE_LIMIT');
    expect(stress).toContain('AUTH_THROTTLE_LIMIT');
  });

  it('keeps production TypeScript build free of test support harness files', () => {
    const tsconfigBuild = readRepoFile('apps/api/tsconfig.build.json');

    expect(tsconfigBuild).toContain('**/test-support/**');
  });

  it('builds the API image from the workspace root without copying local secret surfaces', () => {
    const dockerfile = readRepoFile('apps/api/docker/Dockerfile');
    const dockerignore = readRepoFile('.dockerignore');

    expect(dockerfile).toContain('ARG NODE_IMAGE=node:');
    expect(dockerfile).toContain('FROM ${NODE_IMAGE} AS base');
    expect(dockerfile).toContain('FROM ${NODE_IMAGE} AS runtime');
    // scripts/ci/contracts/package-manager-reference-policy.test.mjs owns how every image installs pnpm.
    expect(dockerfile).toContain('pnpm install --frozen-lockfile');
    expect(dockerfile).toContain(
      'pnpm --dir apps/api exec tsc -p ../../packages/shared/tsconfig.json',
    );
    expect(dockerfile).toContain('test -f packages/database/src/generated/prisma/client.ts');
    expect(dockerfile).toContain('test -f packages/database/src/generated/prisma/sql.ts');
    expect(dockerfile).toContain(
      'pnpm --dir apps/api exec tsc -p ../../packages/database/tsconfig.json',
    );
    expect(dockerfile).toContain('pnpm --dir apps/api exec nest build');
    expect(dockerfile).toMatch(
      /^CMD \["node", "--import", "\.\/dist\/instrument\.js", "dist\/main\.js"\]$/mu,
    );
    expect(dockerfile).not.toContain('prisma db push');
    expect(dockerfile).not.toContain('prisma migrate');

    expect(dockerignore).toContain('.env.*');
    expect(dockerignore).toContain('apps/api/test/stress/reports/.tmp-*');
    // Local auth state and stress temp files stay out of the API and Web image build context.
    expect(dockerignore).toMatch(/^apps\/web\/playwright\/\.auth$/mu);
    expect(dockerignore).toMatch(/^apps\/api\/test\/stress\/fixtures\/\.tmp-\*$/mu);
    expect(dockerignore).toContain('infra/observability/prometheus/secrets/*.local');
  });

  it('exports the API source maps in their own target and leaves none for the runtime image', () => {
    const stages = new Map(
      readRepoFile('apps/api/docker/Dockerfile')
        .split(/^FROM /mu)
        .slice(1)
        .map((stage) => [/ AS (\S+)/u.exec(stage)?.[1] ?? '', stage]),
    );
    const build = stages.get('build') ?? '';
    const steps = [
      'exec nest build',
      'SENTRY_CLI_NO_TELEMETRY=1 SENTRY_CLI_NO_UPDATE_CHECK=1',
      'sentry-cli sourcemap inject dist',
      'cp -R apps/api/dist /workspace/source-maps',
      "find apps/api/dist -name '*.map' -delete",
      'test -z "$remaining"',
    ].map((step) => build.indexOf(step));

    expect(steps).not.toContain(-1);
    expect(steps).toEqual([...steps].sort((left, right) => left - right));
    expect(stages.get('source-maps')).toContain('COPY --from=build /workspace/source-maps /');
    // A build without --target makes the last stage, and the release argument must not break the shared build cache.
    expect([...stages.keys()].at(-1)).toBe('runtime');
    expect(
      [...stages].filter(([, stage]) => stage.includes('SENTRY_RELEASE')).map(([name]) => name),
    ).toEqual(['runtime']);
    expect(stages.get('runtime')).toContain('ARG SENTRY_RELEASE=development');
  });

  it('drops the original source from every exported source map of both images', () => {
    // Owner 2026-12-16: Sentry shows the original file and line only, never the code lines (no source context).
    const strip = /node -e '([^']+)' \/workspace\/source-maps/u;
    const web = readRepoFile('apps/web/docker/Dockerfile');
    const api = readRepoFile('apps/api/docker/Dockerfile');
    const command = strip.exec(web)?.[1];
    expect(command).toBeDefined();
    expect(strip.exec(api)?.[1]).toBe(command);
    const webOrder = [
      'xargs -0 -r cp --parents -t /workspace/source-maps/',
      "node -e '",
      'elif [ "$gate" != closed ]; then exit 1; fi',
    ].map((step) => web.indexOf(step));
    expect(webOrder).not.toContain(-1);
    expect(webOrder).toEqual([...webOrder].sort((left, right) => left - right));
    const apiOrder = [
      'cp -R apps/api/dist /workspace/source-maps',
      "node -e '",
      "find apps/api/dist -name '*.map' -delete",
    ].map((step) => api.indexOf(step));
    expect(apiOrder).not.toContain(-1);
    expect(apiOrder).toEqual([...apiOrder].sort((left, right) => left - right));

    const root = mkdtempSync(join(tmpdir(), 'source-map-strip-'));
    try {
      mkdirSync(join(root, 'server/chunks'), { recursive: true });
      writeFileSync(
        join(root, 'server/chunks/a.js.map'),
        JSON.stringify({
          version: 3,
          debugId: 'debug-id-1',
          sources: ['a.ts'],
          sourcesContent: ['original code a'],
          mappings: 'AAAA',
        }),
      );
      const section = { offset: { line: 0, column: 0 } };
      writeFileSync(
        join(root, 'b.js.map'),
        JSON.stringify({
          version: 3,
          sections: [
            {
              ...section,
              map: {
                version: 3,
                sources: ['b.ts'],
                sourcesContent: ['original code b'],
                mappings: 'AAAA',
              },
            },
          ],
        }),
      );
      writeFileSync(join(root, 'server/chunks/a.js'), '//# sourceMappingURL=a.js.map\n');

      const result = spawnSync(process.execPath, ['-e', command ?? '', root], { encoding: 'utf8' });
      expect(result.stderr).toBe('');
      expect(result.status).toBe(0);
      expect(JSON.parse(readFileSync(join(root, 'server/chunks/a.js.map'), 'utf8'))).toEqual({
        version: 3,
        debugId: 'debug-id-1',
        sources: ['a.ts'],
        mappings: 'AAAA',
      });
      expect(JSON.parse(readFileSync(join(root, 'b.js.map'), 'utf8'))).toEqual({
        version: 3,
        sections: [{ ...section, map: { version: 3, sources: ['b.ts'], mappings: 'AAAA' } }],
      });
      expect(readFileSync(join(root, 'server/chunks/a.js'), 'utf8')).toBe(
        '//# sourceMappingURL=a.js.map\n',
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('checks generated runtime requirements without echoing secret values', () => {
    const entrypoint = readRepoFile('apps/api/docker/entrypoint.sh');
    const dockerfile = readRepoFile('apps/api/docker/Dockerfile');

    expect(entrypoint).toContain('env.manifest.json');
    expect(entrypoint).toContain('containerStartupRequired');
    expect(entrypoint).toContain('missing required env: $name');
    expect(entrypoint).not.toContain('echo "$value"');
    expect(entrypoint).not.toContain('required_env="DATABASE_URL');
    expect(dockerfile).toContain('apps/api/docker/env.manifest.json');
  });

  it('keeps release smoke aligned with the bounded public health schema', () => {
    const releaseSmoke = readRepoFile('infra/user-host/api/api-release-smoke.sh');

    expect(releaseSmoke).toContain('assert_health_response');
    expect(releaseSmoke).toContain('"status"');
    expect(releaseSmoke).toContain('"timestamp"');
    expect(releaseSmoke).toContain('"uptimeSeconds"');
    expect(releaseSmoke).toContain('"failureCodes"');
    for (const forbiddenField of [
      'checks',
      'details',
      'secretSource',
      'secretOrigin',
      'mountPath',
      'rawError',
    ]) {
      expect(releaseSmoke).toContain(forbiddenField);
    }
  });

  it('documents HTTP REST and realtime ingress policy env names in the deploy template', () => {
    const envExample = readRepoFile('infra/user-host/api/.env.api.example');

    for (const envName of ingressPolicyEnvNames) {
      expect(envExample).toMatch(new RegExp(`^${envName}=`, 'mu'));
    }
  });

  it('documents direct nginx TLS example knobs without loading them in the base compose', () => {
    const envExample = readRepoFile('infra/rehearsal/.env.compose.example');
    const compose = readRehearsalFile('compose.api.yml');

    for (const envName of nginxTlsExampleKnobNames) {
      expect(envExample).toContain(`${envName}=`);
    }

    expect(compose).toContain('${NGINX_HTTP_BIND:-127.0.0.1}');
    expect(compose).toContain('${NGINX_HTTP_PORT:-8080}:80');
    expect(compose).not.toContain('${NGINX_HTTPS_PORT');
    expect(compose).not.toContain('NGINX_TLS_CERT_PATH');
  });

  it('proxies public API/auth/health/socket paths and keeps metrics private', () => {
    const apiConf = readRehearsalFile('nginx/conf.d/api.conf');
    const allowlist = readRehearsalFile('nginx/snippets/internal-metrics-allowlist.conf');
    const proxyCommon = readRehearsalFile('nginx/snippets/proxy-common.conf');
    const healthcheck = readRepoFile('apps/api/docker/healthcheck.sh');

    expect(apiConf).toContain('location /api/');
    expect(apiConf).toContain('location /auth/');
    expect(apiConf).toContain('location /socket.io/');
    expect(apiConf).toContain('location = /health');
    expect(apiConf).toContain('location = /health/live');
    expect(apiConf).toContain('location = /health/ready');
    expect(apiConf).toContain('location = /internal/metrics');
    expect(exactNginxLocations(apiConf)).toEqual([
      '/health',
      '/health/live',
      '/health/ready',
      '/internal/metrics',
    ]);
    expect(apiConf).not.toContain('/health/auth');
    expect(apiConf).not.toContain('/health/realtime');
    expect(apiConf).toContain('proxy_set_header Upgrade $http_upgrade');
    expect(apiConf).toContain('proxy_set_header Connection $connection_upgrade');
    expect(apiConf).toContain('proxy_set_header Authorization $http_authorization');
    expect(apiConf).toContain('include /etc/nginx/snippets/internal-metrics-allowlist.conf');
    expect(allowlist).toContain('deny all');
    // The public edge overwrites caller forwarded identity with the socket peer and clears the alternate headers.
    expect(proxyCommon).toMatch(/^proxy_set_header X-Forwarded-For \$remote_addr;$/mu);
    expect(proxyCommon).not.toContain('proxy_add_x_forwarded_for');
    expect(proxyCommon).toMatch(/^proxy_set_header Forwarded "";$/mu);
    expect(proxyCommon).toMatch(/^proxy_set_header X-Real-IP "";$/mu);
    expect(proxyCommon).toContain('X-Request-Id');
    expect(healthcheck).toContain('/health/ready');
    expect(healthcheck).not.toContain('/health/auth');
    expect(healthcheck).not.toContain('/health/realtime');
  });

  it('keeps the TLS/domain example outside the active nginx conf.d mount', () => {
    const compose = readRehearsalFile('compose.api.yml');
    const tlsExample = readRehearsalFile('nginx/examples/api.tls.conf');
    const apiConf = readRehearsalFile('nginx/conf.d/api.conf');

    expect(compose).toContain('./nginx/conf.d:/etc/nginx/conf.d:ro');
    expect(compose).not.toContain('./nginx/examples:/etc/nginx/conf.d');
    expect(tlsExample).toContain('listen 443 ssl');
    expect(tlsExample).toContain('http2 on');
    expect(tlsExample).toContain('return 301 https://$host$request_uri');
    expect(tlsExample).toContain(
      'ssl_certificate /etc/letsencrypt/live/api.example.com/fullchain.pem',
    );
    expect(tlsExample).toContain('location /socket.io/');
    expect(tlsExample).toContain('proxy_set_header Upgrade $http_upgrade');
    expect(tlsExample).toContain('location = /internal/metrics');
    expect(tlsExample).toContain('include /etc/nginx/snippets/internal-metrics-allowlist.conf');
    // The TLS example proxies the same API locations as the active conf.d.
    expect(proxyNginxLocations(tlsExample)).toEqual(proxyNginxLocations(apiConf));
    expect(proxyNginxLocations(apiConf)).toContain('/auth/');
  });

  it('turns off the instance metadata credential source in the API runtime image', () => {
    const runtime = readRepoFile('apps/api/docker/Dockerfile')
      .split(/^FROM /mu)
      .find((stage) => stage.startsWith('${NODE_IMAGE} AS runtime'));

    expect(runtime).toMatch(/^ENV AWS_EC2_METADATA_DISABLED=true$/mu);
  });
});
