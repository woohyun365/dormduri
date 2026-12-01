import assert from 'node:assert/strict';
import test from 'node:test';

import { projectGraphBoundaryViolations } from './project-graph-boundary.mjs';

function graph(edges) {
  const names = ['web', 'api', 'backoffice-web', 'e2e', '@repo/shared'];
  return {
    nodes: Object.fromEntries(names.map((name) => [name, { data: { root: name } }])),
    dependencies: Object.fromEntries(
      names.map((name) => [
        name,
        edges
          .filter(([source]) => source === name)
          .map(([source, target, type = 'static']) => ({ source, target, type })),
      ]),
    ),
  };
}

const allowed = [
  ['e2e', 'web', 'implicit'],
  ['e2e', 'api', 'implicit'],
  ['e2e', 'backoffice-web', 'implicit'],
  ['web', '@repo/shared'],
  ['backoffice-web', '@repo/shared'],
];

test('the e2e workspace may depend on the apps', () => {
  assert.deepEqual(projectGraphBoundaryViolations(graph(allowed)), []);
});

test('a project that depends on the e2e workspace fails, directly or through another project', () => {
  assert.deepEqual(projectGraphBoundaryViolations(graph([...allowed, ['web', 'e2e']])), [
    'web depends on e2e (static)',
  ]);
  assert.deepEqual(
    projectGraphBoundaryViolations(graph([...allowed, ['@repo/shared', 'e2e', 'implicit']])),
    [
      '@repo/shared depends on e2e (implicit)',
      'backoffice-web depends on e2e through another project',
      'web depends on e2e through another project',
    ],
  );
});

test('a graph without the e2e project fails instead of passing silently', () => {
  const withoutE2e = graph(allowed);
  delete withoutE2e.nodes.e2e;
  assert.deepEqual(projectGraphBoundaryViolations(withoutE2e), [
    'the project graph has no e2e project',
  ]);
});
