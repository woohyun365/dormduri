import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  WEB_ENV_KEYS,
  WEB_BUILD_PUBLIC_ENV_KEYS,
  WEB_BUILD_SERVER_ENV_KEYS,
  WEB_BUILD_SECRET_ENV_KEYS,
  WEB_RUNTIME_SERVER_ENV_KEYS,
} from './env.schema';

const repoRoot = resolve(process.cwd(), '../..');
const dockerfile = readFileSync(resolve(repoRoot, 'apps/web/docker/Dockerfile'), 'utf8');
const rehearsalCompose = readFileSync(resolve(repoRoot, 'infra/rehearsal/compose.web.yml'), 'utf8');
const userHostCompose = readFileSync(resolve(repoRoot, 'infra/user-host/compose.yml'), 'utf8');

describe('Web deployment env projection', () => {
  it('projects production browser inputs through explicit build args', () => {
    for (const key of [
      'NEXT_PUBLIC_APP_URL',
      'NEXT_PUBLIC_API_URL',
      'NEXT_PUBLIC_SENTRY_ENABLED',
      'NEXT_PUBLIC_SENTRY_DSN',
      'NEXT_PUBLIC_WEB_OBSERVABILITY_ENVIRONMENT',
      'NEXT_PUBLIC_WEB_RELEASE',
      'NEXT_PUBLIC_CLOUDFLARE_WEB_ANALYTICS_TOKEN',
    ]) {
      expect(WEB_BUILD_PUBLIC_ENV_KEYS).toContain(key);
      expect(dockerfile).toContain(`ARG ${key}`);
      expect(dockerfile).toContain(`ENV ${key}=\${${key}}`);
    }
  });

  it('keeps server runtime env out of the browser-public projection', () => {
    for (const key of WEB_RUNTIME_SERVER_ENV_KEYS) {
      expect(WEB_BUILD_PUBLIC_ENV_KEYS).not.toContain(key);
      expect(rehearsalCompose).toContain(`${key}:`);
      expect(dockerfile).not.toMatch(new RegExp(`^(?:ARG|ENV) ${key}(?:=|$)`, 'mu'));
    }
  });

  it('passes every target-required server runtime key from the Web stage host compose', () => {
    const required = WEB_ENV_KEYS.filter(
      (entry) => entry.scope === 'runtime-server' && entry.requirement === 'target-required',
    ).map((entry) => entry.key);
    expect(required.length).toBeGreaterThan(0);
    for (const key of required) expect(userHostCompose).toMatch(new RegExp(`^ {6}${key}:`, 'mu'));
  });

  it('projects non-secret build server inputs without mixing them into runtime env', () => {
    for (const key of WEB_BUILD_SERVER_ENV_KEYS) {
      expect(dockerfile).toContain(`ARG ${key}`);
      expect(dockerfile).toContain(`ENV ${key}=\${${key}}`);
      expect(rehearsalCompose).not.toContain(`      ${key}:`);
    }
  });

  it('takes no Sentry upload secret, organization or project into the image build', () => {
    expect(WEB_BUILD_SECRET_ENV_KEYS).toEqual([]);
    expect(dockerfile).not.toContain('type=secret');
    expect(dockerfile).not.toMatch(/^(?:ARG|ENV) SENTRY_(?:AUTH_TOKEN|ORG|PROJECT)\b/mu);
  });

  it('defaults the server release to the browser release so the source map gate sees one value', () => {
    expect(dockerfile).toMatch(/^ARG SENTRY_RELEASE=\$\{NEXT_PUBLIC_WEB_RELEASE\}$/mu);
    expect(dockerfile.indexOf('ARG NEXT_PUBLIC_WEB_RELEASE')).toBeLessThan(
      dockerfile.indexOf('ARG SENTRY_RELEASE='),
    );
  });
});
