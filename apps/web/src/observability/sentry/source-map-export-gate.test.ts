import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// The web image build decides its source-map export with the gate function of next.config.ts (build-config.ts): Turbopack
// writes server `.map` files even when the gate is closed, so a closed gate must leave the export, and the CD upload job, empty.
const repoRoot = resolve(process.cwd(), '../..');
const dockerfile = readFileSync(resolve(repoRoot, 'apps/web/docker/Dockerfile'), 'utf8');
const exportRun = dockerfile
  .split(/\n(?=\S)/u)
  .find((block) => block.startsWith('RUN ') && block.includes('/workspace/source-maps'));
const gateCommand =
  /gate=\$\(node (--disable-warning=MODULE_TYPELESS_PACKAGE_JSON --input-type=module) -e '([^']+)'\)/u.exec(
    exportRun ?? '',
  );
const OPEN = {
  SENTRY_SOURCE_MAP_UPLOAD_ENABLED: '1',
  SENTRY_RELEASE_EVIDENCE_APPROVED: '1',
  SENTRY_RELEASE: 'commit-sha',
  NEXT_PUBLIC_WEB_RELEASE: 'commit-sha',
};

function runGate(env: Record<string, string>): string {
  if (!gateCommand) throw new Error('the source-map export does not run the gate command');
  const [, flags, code] = gateCommand;
  if (flags === undefined || code === undefined)
    throw new Error('the gate command has no flags or code');
  const result = spawnSync(process.execPath, [...flags.split(' '), '-e', code], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { NODE_ENV: 'test', PATH: process.env.PATH ?? '', ...env },
  });
  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  return result.stdout;
}

describe('web image source-map export gate', () => {
  it('prints open only for the gate that next.config.ts opens', () => {
    expect(runGate(OPEN)).toBe('open\n');
    const closed: Record<string, Partial<Record<keyof typeof OPEN, string>>> = {
      'upload switch off': { SENTRY_SOURCE_MAP_UPLOAD_ENABLED: '0' },
      'release evidence not approved': { SENTRY_RELEASE_EVIDENCE_APPROVED: '0' },
      'server release differs': { SENTRY_RELEASE: 'other-sha' },
      'development release': {
        SENTRY_RELEASE: 'development',
        NEXT_PUBLIC_WEB_RELEASE: 'development',
      },
    };
    for (const [name, change] of Object.entries(closed)) {
      expect(runGate({ ...OPEN, ...change }), name).toBe('closed\n');
    }
    const withoutServerRelease = {
      SENTRY_SOURCE_MAP_UPLOAD_ENABLED: '1',
      SENTRY_RELEASE_EVIDENCE_APPROVED: '1',
      NEXT_PUBLIC_WEB_RELEASE: 'commit-sha',
    };
    expect(runGate(withoutServerRelease), 'server release missing').toBe('closed\n');
    expect(runGate({}), 'no build env').toBe('closed\n');
  });

  it('copies source maps only when the gate prints open and fails the build on any other output', () => {
    const run = exportRun ?? '';
    const order = [
      'gate=$(node ',
      'if [ "$gate" = open ]; then',
      "find static server -name '*.js.map' -exec cp --parents -t /workspace/source-maps/ {} +",
      'xargs -0 -r cp --parents -t /workspace/source-maps/ < /tmp/js-with-maps',
      'elif [ "$gate" != closed ]; then exit 1; fi',
      "find static server standalone -name '*.map' -delete",
    ].map((step) => run.indexOf(step));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((left, right) => left - right));
    expect(run.match(/cp --parents -t \/workspace\/source-maps\//gu)).toHaveLength(2);
  });
});
