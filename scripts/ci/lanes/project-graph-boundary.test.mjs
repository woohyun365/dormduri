import assert from 'node:assert/strict';
import test from 'node:test';

import {
  e2eDirectionViolations,
  projectGraphBoundaryViolations,
  tagBoundaryViolations,
} from './project-graph-boundary.mjs';

// The projects of the workspace with their package.json nx.tags (docs/architecture/decisions/infra.md
// `infra.arch.code-unit`).
const TAGS = {
  web: ['scope:user', 'type:app-web'],
  api: ['scope:user', 'type:app-api'],
  'backoffice-web': ['scope:backoffice', 'type:app-web'],
  'backoffice-api': ['scope:backoffice', 'type:app-api'],
  e2e: ['scope:e2e', 'type:e2e'],
  'infra-contract-tests': ['scope:infra', 'type:test'],
  '@repo/legal-contract': ['scope:legal', 'type:contract'],
  '@repo/legal-util': ['scope:legal', 'type:util'],
  '@repo/shared': ['scope:shared', 'type:contract'],
  '@repo/database': ['scope:shared', 'type:data-access-api'],
  '@repo/tsconfig': ['scope:tooling', 'type:config'],
  '@repo/eslint-config': ['scope:tooling', 'type:config'],
};
const tooling = ['@repo/eslint-config', '@repo/tsconfig'];
// The dependencies of the workspace graph (static unless marked), as `nx graph` reports them.
const WORKSPACE_EDGES = [
  ['@repo/database', '@repo/eslint-config'],
  ['@repo/database', '@repo/tsconfig', 'implicit'],
  ['@repo/legal-contract', '@repo/eslint-config'],
  ['@repo/legal-contract', '@repo/tsconfig', 'implicit'],
  ['@repo/legal-util', '@repo/eslint-config'],
  ['@repo/legal-util', '@repo/legal-contract'],
  ['@repo/legal-util', '@repo/tsconfig', 'implicit'],
  ['@repo/shared', '@repo/eslint-config'],
  ['@repo/shared', '@repo/legal-contract'],
  ['@repo/shared', '@repo/tsconfig', 'implicit'],
  ...['api', 'backoffice-api'].flatMap((app) =>
    ['@repo/database', '@repo/legal-contract', '@repo/legal-util', '@repo/shared', ...tooling].map(
      (target) => [app, target],
    ),
  ),
  ...['web', 'backoffice-web'].flatMap((app) =>
    ['@repo/legal-contract', '@repo/legal-util', '@repo/shared', ...tooling].map((target) => [
      app,
      target,
    ]),
  ),
  ['e2e', '@repo/shared'],
  ...tooling.map((target) => ['e2e', target]),
  ...['api', 'backoffice-api', 'web', 'backoffice-web'].map((app) => ['e2e', app, 'implicit']),
  ['infra-contract-tests', '@repo/eslint-config'],
];

function graph({ edges = WORKSPACE_EDGES, tags = TAGS, names = Object.keys(tags) } = {}) {
  return {
    nodes: Object.fromEntries(
      names.map((name) => [name, { name, data: { root: name, tags: tags[name] ?? [] } }]),
    ),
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

test('the workspace graph passes both boundaries', () => {
  assert.deepEqual(projectGraphBoundaryViolations(graph()), []);
});

test('the e2e workspace may depend on the apps', () => {
  assert.deepEqual(e2eDirectionViolations(graph()), []);
});

test('a project that depends on the e2e workspace fails, directly or through another project', () => {
  assert.deepEqual(e2eDirectionViolations(graph({ edges: [...WORKSPACE_EDGES, ['web', 'e2e']] })), [
    'web depends on e2e (static)',
  ]);
  assert.deepEqual(
    e2eDirectionViolations(
      graph({ edges: [...WORKSPACE_EDGES, ['@repo/shared', 'e2e', 'implicit']] }),
    ),
    [
      '@repo/shared depends on e2e (implicit)',
      'api depends on e2e through another project',
      'backoffice-api depends on e2e through another project',
      'backoffice-web depends on e2e through another project',
      'web depends on e2e through another project',
    ],
  );
});

test('a graph without the e2e project fails instead of passing silently', () => {
  const names = Object.keys(TAGS).filter((name) => name !== 'e2e');
  const withoutE2e = graph({
    names,
    edges: WORKSPACE_EDGES.filter(([source, target]) => source !== 'e2e' && target !== 'e2e'),
  });
  assert.deepEqual(e2eDirectionViolations(withoutE2e), ['the project graph has no e2e project']);
  assert.deepEqual(projectGraphBoundaryViolations(withoutE2e), [
    'the project graph has no e2e project',
  ]);
});

test('a Legal library that depends on the shared package fails the scope constraint', () => {
  assert.deepEqual(
    tagBoundaryViolations(
      graph({ edges: [...WORKSPACE_EDGES, ['@repo/legal-contract', '@repo/shared']] }),
    ),
    [
      '@repo/legal-contract [scope:legal] may not depend on @repo/shared [scope:shared,type:contract] (static)',
    ],
  );
});

test('a Web app that depends on the database package fails the type constraint', () => {
  assert.deepEqual(
    tagBoundaryViolations(graph({ edges: [...WORKSPACE_EDGES, ['web', '@repo/database']] })),
    [
      'web [type:app-web] may not depend on @repo/database [scope:shared,type:data-access-api] (static)',
    ],
  );
});

test('a project without scope and type tags fails, and so does every dependency on it', () => {
  // Nx adds npm:private to every private package, so a project without nx.tags still has that one tag.
  const violations = tagBoundaryViolations(
    graph({ tags: { ...TAGS, '@repo/legal-util': ['npm:private'] } }),
  );
  assert.ok(
    violations.includes('@repo/legal-util has no scope:* and type:* tags (package.json nx.tags)'),
  );
  assert.ok(
    tagBoundaryViolations(
      graph({ tags: { ...TAGS, '@repo/legal-util': ['scope:legal'] } }),
    ).includes('@repo/legal-util has no scope:* and type:* tags (package.json nx.tags)'),
  );
  assert.ok(
    violations.includes(
      'web [type:app-web] may not depend on @repo/legal-util [npm:private] (static)',
    ),
  );
  // The untagged project's own dependencies are not judged: it has no source tag to constrain.
  assert.ok(!violations.some((violation) => violation.startsWith('@repo/legal-util [')));
});

test('the shared package may use the Legal contract and nothing else of the Legal scope', () => {
  assert.deepEqual(tagBoundaryViolations(graph()), []);
  assert.deepEqual(
    tagBoundaryViolations(
      graph({ edges: [...WORKSPACE_EDGES, ['@repo/shared', '@repo/legal-util']] }),
    ),
    [
      '@repo/shared [scope:shared] may not depend on @repo/legal-util [scope:legal,type:util] (static)',
      '@repo/shared [type:contract] may not depend on @repo/legal-util [scope:legal,type:util] (static)',
    ],
  );
});

test('apps do not depend on each other, implicit edges included', () => {
  assert.deepEqual(
    tagBoundaryViolations(
      graph({ edges: [...WORKSPACE_EDGES, ['backoffice-web', 'backoffice-api', 'implicit']] }),
    ),
    [
      'backoffice-web [type:app-web] may not depend on backoffice-api [scope:backoffice,type:app-api] (implicit)',
    ],
  );
});

test('dependencies on external packages are not judged', () => {
  const withExternal = graph();
  withExternal.dependencies['@repo/legal-contract'].push({
    source: '@repo/legal-contract',
    target: 'npm:zod',
    type: 'static',
  });
  assert.deepEqual(tagBoundaryViolations(withExternal), []);
});
