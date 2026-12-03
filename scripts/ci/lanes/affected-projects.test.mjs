import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  affectedLogLine,
  affectedProjects,
  LIBRARY_PROJECTS,
  TOOLING_PROJECTS,
  lanesForProjects,
  loadProjectGraph,
  NX_ENV,
  NX_TIMEOUT_MS,
  parseAffectedLogLine,
  PROJECT_LANES,
  projectsDependingOn,
  projectsForFiles,
} from './affected-projects.mjs';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

test('every project of this tree maps to a CI lane or is a library or tooling project', () => {
  const graph = loadProjectGraph({ cwd: repoRoot });
  const projects = Object.keys(graph.nodes).sort();
  assert.deepEqual(
    projects,
    [...Object.keys(PROJECT_LANES), ...LIBRARY_PROJECTS, ...TOOLING_PROJECTS].sort(),
  );
  assert.doesNotThrow(() => lanesForProjects(projects));
});

test('projects map to their lanes and libraries map to none', () => {
  assert.deepEqual(lanesForProjects(['backoffice-web', 'infra-contract-tests', '@repo/database']), {
    web: false,
    api: false,
    backoffice: true,
    shared: false,
    e2e: false,
    infra: true,
  });
  assert.deepEqual(Object.values(lanesForProjects([...LIBRARY_PROJECTS, ...TOOLING_PROJECTS])), [
    false,
    false,
    false,
    false,
    false,
    false,
  ]);
  // The Legal domain libraries run in the Shared contract gate.
  assert.deepEqual(lanesForProjects(['@repo/legal-contract', '@repo/legal-util']), {
    web: false,
    api: false,
    backoffice: false,
    shared: true,
    e2e: false,
    infra: false,
  });
  assert.throws(() => lanesForProjects(['web', 'future-app']), /future-app has no CI lane/u);
});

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
  // A hung run is killed and throws (fail-open) well before the classify job's own limit ends the job without outputs.
  assert.equal(calls[0].timeout, NX_TIMEOUT_MS);
  const classifyMinutes = Number(
    readFileSync(`${repoRoot}.github/workflows/ci.yml`, 'utf8').match(
      /\n {2}classify:\n(?: {4}.*\n)*? {4}timeout-minutes: (\d+)\n/u,
    )?.[1],
  );
  assert.ok(NX_TIMEOUT_MS <= (classifyMinutes * 60_000) / 2, `classify job ${classifyMinutes} min`);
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

test('files select their owning project and every project that depends on it', () => {
  assert.deepEqual(projectsForFiles(fixtureGraph, ['apps/web/src/page.tsx']), ['e2e', 'web']);
  assert.deepEqual(projectsForFiles(fixtureGraph, ['apps/backoffice-web/e2e/support/totp.ts']), [
    'backoffice-web',
    'e2e',
  ]);
  assert.deepEqual(projectsForFiles(fixtureGraph, ['packages/tsconfig/base.json']), [
    '@repo/shared',
    '@repo/tsconfig',
    'backoffice-web',
    'e2e',
    'web',
  ]);
  // A sibling directory with the same prefix is not inside the project root.
  assert.deepEqual(
    projectsForFiles(fixtureGraph, ['apps/web-next/page.tsx', 'docs/README.md']),
    [],
  );
  assert.deepEqual(projectsDependingOn(fixtureGraph, 'web'), ['e2e']);
  assert.deepEqual(projectsDependingOn(fixtureGraph, 'e2e'), []);
});

test('the classify log line carries the affected projects or the failure', () => {
  const line = affectedLogLine(['e2e', 'web']);
  assert.equal(line, 'nx affected projects: ["e2e","web"]');
  assert.deepEqual(parseAffectedLogLine(`2026-11-30T00:00:00Z ${line}\nnext`), ['e2e', 'web']);
  assert.equal(parseAffectedLogLine(affectedLogLine(null)), null);
  assert.equal(parseAffectedLogLine('no classify line'), undefined);
});
