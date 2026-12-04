import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  affectedProjects,
  loadProjectGraph,
  NX_ENV,
  NX_TIMEOUT_MS,
  projectsDependingOn,
} from './affected-projects.mjs';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

test('Nx affected runs once per call between two commits, or a base and the working tree', () => {
  const calls = [];
  const run = (command, args, options) => {
    calls.push({ command, args, cwd: options.cwd, env: options.env, timeout: options.timeout });
    return '["web","e2e"]\n';
  };
  assert.deepEqual(affectedProjects({ base: 'b', head: 'h', cwd: '/repo', run }), ['e2e', 'web']);
  assert.deepEqual(affectedProjects({ base: 'b', cwd: '/repo', run }), ['e2e', 'web']);
  assert.equal(calls[0].command, '/repo/node_modules/.bin/nx');
  assert.deepEqual(calls[0].args, [
    'show',
    'projects',
    '--affected',
    '--base=b',
    '--head=h',
    '--json',
  ]);
  assert.deepEqual(calls[1].args, ['show', 'projects', '--affected', '--base=b', '--json']);
  for (const [key, value] of Object.entries(NX_ENV)) assert.equal(calls[0].env[key], value);
  // A hung run is killed and throws (fail-open) well before the plan job's own limit ends the job without outputs. A
  // plan runs Nx at most three times (the project graph, task-level affected and, for a lockfile change, project-level
  // affected).
  assert.equal(calls[0].timeout, NX_TIMEOUT_MS);
  const planMinutes = Number(
    readFileSync(`${repoRoot}.github/workflows/ci.yml`, 'utf8').match(
      /\n {2}plan:\n(?: {4}.*\n)*? {4}timeout-minutes: (\d+)\n/u,
    )?.[1],
  );
  assert.ok(3 * NX_TIMEOUT_MS <= (planMinutes * 60_000) / 2, `plan job ${planMinutes} min`);
  assert.throws(() => affectedProjects({ cwd: '/repo', run }), /needs a base commit/u);
  assert.throws(
    () => affectedProjects({ base: 'b', head: 'h', run: () => '{"web":true}' }),
    /not a project name list/u,
  );
});

const fixtureGraph = {
  nodes: {
    web: { data: { root: 'apps/web' } },
    'backoffice-web': { data: { root: 'apps/backoffice-web' } },
    e2e: { data: { root: 'e2e' } },
    '@repo/shared': { data: { root: 'packages/shared' } },
    '@repo/tsconfig': { data: { root: 'packages/tsconfig' } },
  },
  dependencies: {
    web: [
      { source: 'web', target: '@repo/shared', type: 'static' },
      { source: 'web', target: 'npm:react', type: 'static' },
    ],
    'backoffice-web': [{ source: 'backoffice-web', target: '@repo/shared', type: 'static' }],
    e2e: [
      { source: 'e2e', target: 'web', type: 'implicit' },
      { source: 'e2e', target: 'backoffice-web', type: 'implicit' },
    ],
    '@repo/shared': [{ source: '@repo/shared', target: '@repo/tsconfig', type: 'implicit' }],
    '@repo/tsconfig': [],
  },
};

test('projects that depend on a project, directly or through others', () => {
  assert.deepEqual(projectsDependingOn(fixtureGraph, 'web'), ['e2e']);
  assert.deepEqual(projectsDependingOn(fixtureGraph, 'e2e'), []);
});
