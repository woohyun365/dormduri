import assert from 'node:assert/strict';
import test from 'node:test';

import {
  dataAccessLibraryViolations,
  e2eDirectionViolations,
  neutralLibraryViolations,
  SHARED_DATA_ACCESS_PROJECTS,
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
  ...Object.fromEntries(
    [
      'infra',
      'infra-user-host',
      'infra-backoffice-host',
      'infra-observability',
      'infra-aws',
      'infra-database',
      'infra-rehearsal',
      'infra-release',
      'infra-tooling',
      'infra-load-test',
    ].map((name) => [name, ['scope:infra', 'type:tooling']]),
  ),
  '@repo/legal-contract': ['scope:legal', 'type:contract'],
  '@repo/legal-util': ['scope:legal', 'type:util'],
  '@repo/profile-contract': ['scope:profile', 'type:contract'],
  '@repo/profile-util': ['scope:profile', 'type:util'],
  '@repo/account-contract': ['scope:account', 'type:contract'],
  '@repo/account-data-access': ['scope:account', 'type:data-access-api'],
  '@repo/retention-data-access': ['scope:retention', 'type:data-access-api'],
  '@repo/safety-contract': ['scope:safety', 'type:contract'],
  '@repo/safety-util': ['scope:safety', 'type:util'],
  '@repo/safety-data-access': ['scope:safety', 'type:data-access-api'],
  '@repo/notifications-contract': ['scope:notifications', 'type:contract'],
  '@repo/notifications-data-access': ['scope:notifications', 'type:data-access-api'],
  '@repo/support-data-access': ['scope:support', 'type:data-access-api'],
  '@repo/moderation-util': ['scope:moderation', 'type:util'],
  '@repo/moderation-data-access': ['scope:moderation', 'type:data-access-api'],
  '@repo/matching-data-access': ['scope:matching', 'type:data-access-api'],
  '@repo/product-metrics-contract': ['scope:product-metrics', 'type:contract'],
  '@repo/shared': ['scope:shared', 'type:contract'],
  '@repo/database': ['scope:shared', 'type:data-access-api'],
  '@repo/tsconfig': ['scope:tooling', 'type:config'],
  '@repo/eslint-config': ['scope:tooling', 'type:config'],
  ...Object.fromEntries(
    [
      'agent-workflow',
      'ci-tooling',
      'repo-contracts',
      'ops-tooling',
      'repo-artifacts',
      'repo-git',
    ].map((name) => [name, ['scope:tooling', 'type:tooling']]),
  ),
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
  ['@repo/profile-contract', '@repo/eslint-config'],
  ['@repo/profile-contract', '@repo/tsconfig', 'implicit'],
  ['@repo/profile-util', '@repo/eslint-config'],
  ['@repo/profile-util', '@repo/profile-contract'],
  ['@repo/profile-util', '@repo/tsconfig', 'implicit'],
  ['@repo/account-contract', '@repo/eslint-config'],
  ['@repo/account-contract', '@repo/legal-contract'],
  ['@repo/account-contract', '@repo/profile-contract'],
  ['@repo/account-contract', '@repo/tsconfig', 'implicit'],
  ['@repo/retention-data-access', '@repo/eslint-config'],
  ['@repo/retention-data-access', '@repo/account-contract'],
  ['@repo/retention-data-access', '@repo/database'],
  ['@repo/retention-data-access', '@repo/tsconfig', 'implicit'],
  ['api', '@repo/retention-data-access'],
  ['backoffice-api', '@repo/retention-data-access'],
  ['@repo/safety-contract', '@repo/eslint-config'],
  ['@repo/safety-contract', '@repo/tsconfig', 'implicit'],
  ['@repo/safety-util', '@repo/eslint-config'],
  ['@repo/safety-util', '@repo/safety-contract'],
  ['@repo/safety-util', '@repo/tsconfig', 'implicit'],
  ['api', '@repo/safety-contract'],
  ['web', '@repo/safety-contract'],
  ['api', '@repo/safety-util'],
  ['@repo/safety-data-access', '@repo/eslint-config'],
  ['@repo/safety-data-access', '@repo/database'],
  ['@repo/safety-data-access', '@repo/safety-util'],
  ['@repo/safety-data-access', '@repo/tsconfig', 'implicit'],
  ['backoffice-api', '@repo/safety-util'],
  ['backoffice-api', '@repo/safety-data-access'],
  ['@repo/matching-data-access', '@repo/eslint-config'],
  ['@repo/matching-data-access', '@repo/database'],
  ['@repo/matching-data-access', '@repo/tsconfig', 'implicit'],
  ['backoffice-api', '@repo/matching-data-access'],
  ['web', '@repo/notifications-contract'],
  ['@repo/notifications-contract', '@repo/eslint-config'],
  ['@repo/notifications-contract', '@repo/tsconfig', 'implicit'],
  ['@repo/notifications-data-access', '@repo/eslint-config'],
  ['@repo/notifications-data-access', '@repo/database'],
  ['@repo/notifications-data-access', '@repo/notifications-contract'],
  ['@repo/notifications-data-access', '@repo/tsconfig', 'implicit'],
  ['api', '@repo/notifications-contract'],
  ['api', '@repo/notifications-data-access'],
  ['backoffice-api', '@repo/notifications-data-access'],
  ['@repo/support-data-access', '@repo/eslint-config'],
  ['@repo/support-data-access', '@repo/database'],
  ['@repo/support-data-access', '@repo/tsconfig', 'implicit'],
  ['api', '@repo/support-data-access'],
  ['backoffice-api', '@repo/support-data-access'],
  ['@repo/moderation-util', '@repo/eslint-config'],
  ['@repo/moderation-util', '@repo/tsconfig', 'implicit'],
  ['@repo/moderation-data-access', '@repo/eslint-config'],
  ['@repo/moderation-data-access', '@repo/database'],
  ['@repo/moderation-data-access', '@repo/moderation-util'],
  ['@repo/moderation-data-access', '@repo/tsconfig', 'implicit'],
  ...['api', 'backoffice-api'].flatMap((app) => [
    [app, '@repo/moderation-util'],
    [app, '@repo/moderation-data-access'],
  ]),
  ['@repo/product-metrics-contract', '@repo/eslint-config'],
  ['@repo/product-metrics-contract', '@repo/profile-contract'],
  ['@repo/product-metrics-contract', '@repo/tsconfig', 'implicit'],
  ['api', '@repo/product-metrics-contract'],
  ['backoffice-api', '@repo/product-metrics-contract'],
  ['web', '@repo/product-metrics-contract'],
  ['@repo/account-data-access', '@repo/eslint-config'],
  ['@repo/account-data-access', '@repo/account-contract'],
  ['@repo/account-data-access', '@repo/database'],
  ['@repo/account-data-access', '@repo/tsconfig', 'implicit'],
  ['api', '@repo/account-data-access'],
  ['backoffice-api', '@repo/account-data-access'],
  ['@repo/shared', '@repo/eslint-config'],
  ['@repo/shared', '@repo/account-contract'],
  ['@repo/shared', '@repo/legal-contract'],
  ['@repo/shared', '@repo/profile-contract'],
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
  ...['api', 'web'].flatMap((app) =>
    ['@repo/account-contract', '@repo/profile-contract', '@repo/profile-util'].map((target) => [
      app,
      target,
    ]),
  ),
  ['e2e', '@repo/shared'],
  ...tooling.map((target) => ['e2e', target]),
  ...['api', 'backoffice-api', 'web', 'backoffice-web'].map((app) => ['e2e', app, 'implicit']),
  ['infra', '@repo/eslint-config'],
  // The scripts/* tooling projects and the infra component projects import each other's modules.
  ['ci-tooling', 'repo-artifacts'],
  ['ci-tooling', 'infra-tooling'],
  ['infra-tooling', 'ci-tooling'],
  ['infra-tooling', 'repo-artifacts'],
  ['infra-tooling', 'infra-user-host'],
  ['infra-tooling', 'infra-backoffice-host'],
  ['infra-tooling', 'infra-observability'],
  ['infra-tooling', 'infra-load-test'],
  ['infra-user-host', 'infra-tooling'],
  ['infra-user-host', 'infra-tooling', 'dynamic'],
  ['infra-user-host', 'infra-release'],
  ['infra-user-host', 'repo-artifacts'],
  ['infra-backoffice-host', 'infra-tooling'],
  ['infra-backoffice-host', 'infra-tooling', 'dynamic'],
  ['infra-backoffice-host', 'infra-user-host'],
  ['infra-backoffice-host', 'infra-release'],
  ['infra-observability', 'repo-artifacts'],
  ['infra-observability', 'infra-tooling'],
  ['infra-observability', 'infra-user-host'],
  ['infra-aws', 'infra-user-host'],
  ['infra-aws', 'infra-backoffice-host'],
  ['infra-rehearsal', 'repo-artifacts'],
  ['infra-rehearsal', 'infra-tooling'],
  ['infra-release', 'infra-user-host'],
  ['infra-load-test', 'infra-user-host'],
  ['infra-load-test', 'infra-rehearsal'],
  ['ops-tooling', 'repo-artifacts'],
  ['ops-tooling', 'ci-tooling'],
  ['ops-tooling', 'repo-contracts'],
  ['repo-artifacts', 'repo-git'],
  ['repo-artifacts', 'ci-tooling', 'dynamic'],
  ['repo-git', 'ci-tooling'],
  ['repo-git', 'repo-artifacts'],
  ['agent-workflow', 'ci-tooling'],
  ['agent-workflow', 'repo-artifacts'],
];

// The runtime dependency fields of the package.json files, by project root (the fixture root is the project name).
const MANIFESTS = {
  '@repo/legal-contract': { dependencies: { zod: '^4' } },
  '@repo/legal-util': { dependencies: { '@repo/legal-contract': 'workspace:*' } },
  '@repo/profile-contract': { dependencies: { zod: '^4' } },
  '@repo/profile-util': { dependencies: { '@repo/profile-contract': 'workspace:*' } },
  '@repo/account-contract': {
    dependencies: {
      '@repo/legal-contract': 'workspace:*',
      '@repo/profile-contract': 'workspace:*',
      zod: '^4',
    },
  },
  '@repo/retention-data-access': {
    dependencies: {
      '@repo/account-contract': 'workspace:*',
      '@repo/database': 'workspace:*',
      zod: '^4',
    },
  },
  '@repo/safety-contract': { dependencies: { zod: '^4' } },
  '@repo/safety-util': { dependencies: { '@repo/safety-contract': 'workspace:*' } },
  '@repo/safety-data-access': {
    dependencies: { '@repo/database': 'workspace:*', '@repo/safety-util': 'workspace:*' },
  },
  '@repo/notifications-contract': { dependencies: { zod: '^4' } },
  '@repo/notifications-data-access': {
    dependencies: {
      '@repo/database': 'workspace:*',
      '@repo/notifications-contract': 'workspace:*',
    },
  },
  '@repo/support-data-access': { dependencies: { '@repo/database': 'workspace:*' } },
  '@repo/matching-data-access': { dependencies: { '@repo/database': 'workspace:*' } },
  '@repo/moderation-util': {},
  '@repo/moderation-data-access': {
    dependencies: { '@repo/database': 'workspace:*', '@repo/moderation-util': 'workspace:*' },
  },
  '@repo/account-data-access': {
    dependencies: { '@repo/account-contract': 'workspace:*', '@repo/database': 'workspace:*' },
  },
  '@repo/product-metrics-contract': {
    dependencies: { '@repo/profile-contract': 'workspace:*', zod: '^4' },
  },
  '@repo/shared': {
    dependencies: {
      '@repo/account-contract': 'workspace:*',
      '@repo/legal-contract': 'workspace:*',
      '@repo/profile-contract': 'workspace:*',
      zod: '^4',
    },
  },
  web: { dependencies: { next: '^16', react: '^19', '@repo/shared': 'workspace:*' } },
};
const readManifests =
  (manifests = MANIFESTS) =>
  (root) =>
    manifests[root] ?? {};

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

test('the workspace graph passes every boundary', () => {
  assert.deepEqual(projectGraphBoundaryViolations(graph(), readManifests()), []);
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
  assert.deepEqual(projectGraphBoundaryViolations(withoutE2e, readManifests()), [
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

test('an app that depends on a repository tooling project fails the type constraint', () => {
  assert.deepEqual(
    tagBoundaryViolations(graph({ edges: [...WORKSPACE_EDGES, ['api', 'repo-artifacts']] })),
    ['api [type:app-api] may not depend on repo-artifacts [scope:tooling,type:tooling] (static)'],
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

// The account and profile libraries sit between the shared package and its base: account builds on profile, the
// shared package builds on both, so the reverse edges would close a package cycle (#1161).
test('a profile library that depends on the account contract or the shared package fails the scope constraint', () => {
  assert.deepEqual(
    tagBoundaryViolations(
      graph({
        edges: [
          ...WORKSPACE_EDGES,
          ['@repo/profile-contract', '@repo/account-contract'],
          ['@repo/profile-util', '@repo/shared'],
        ],
      }),
    ),
    [
      '@repo/profile-contract [scope:profile] may not depend on @repo/account-contract [scope:account,type:contract] (static)',
      '@repo/profile-util [scope:profile] may not depend on @repo/shared [scope:shared,type:contract] (static)',
    ],
  );
});

test('the account contract may use the profile and Legal contracts and nothing else outside its scope', () => {
  assert.deepEqual(
    tagBoundaryViolations(
      graph({
        edges: [
          ...WORKSPACE_EDGES,
          ['@repo/account-contract', '@repo/shared'],
          ['@repo/account-contract', '@repo/profile-util'],
          ['@repo/account-contract', '@repo/legal-util'],
        ],
      }),
    ),
    [
      '@repo/account-contract [scope:account] may not depend on @repo/legal-util [scope:legal,type:util] (static)',
      '@repo/account-contract [scope:account] may not depend on @repo/profile-util [scope:profile,type:util] (static)',
      '@repo/account-contract [scope:account] may not depend on @repo/shared [scope:shared,type:contract] (static)',
      '@repo/account-contract [type:contract] may not depend on @repo/legal-util [scope:legal,type:util] (static)',
      '@repo/account-contract [type:contract] may not depend on @repo/profile-util [scope:profile,type:util] (static)',
    ],
  );
});

test('the retention data-access library may use the account contract and the database package and nothing else outside its scope', () => {
  assert.deepEqual(
    tagBoundaryViolations(
      graph({
        edges: [
          ...WORKSPACE_EDGES,
          ['backoffice-api', '@repo/retention-data-access'],
          ['@repo/retention-data-access', '@repo/profile-contract'],
          ['@repo/retention-data-access', '@repo/shared'],
          ['web', '@repo/retention-data-access'],
        ],
      }),
    ),
    [
      '@repo/retention-data-access [scope:retention] may not depend on @repo/profile-contract [scope:profile,type:contract] (static)',
      '@repo/retention-data-access [scope:retention] may not depend on @repo/shared [scope:shared,type:contract] (static)',
      'web [type:app-web] may not depend on @repo/retention-data-access [scope:retention,type:data-access-api] (static)',
    ],
  );
});

// The notifications writer is the one library both API apps share for notifications (docs/architecture/decisions/infra.md
// infra.arch.code-unit). The user Web reads notifications through the contract only.
test('the notifications data-access library may use its contract and the database package, and only the API apps may use it', () => {
  assert.deepEqual(
    tagBoundaryViolations(
      graph({
        edges: [
          ...WORKSPACE_EDGES,
          ['backoffice-api', '@repo/notifications-data-access'],
          ['@repo/notifications-data-access', '@repo/retention-data-access'],
          ['@repo/notifications-data-access', '@repo/shared'],
          ['web', '@repo/notifications-data-access'],
        ],
      }),
    ),
    [
      '@repo/notifications-data-access [scope:notifications] may not depend on @repo/retention-data-access [scope:retention,type:data-access-api] (static)',
      '@repo/notifications-data-access [scope:notifications] may not depend on @repo/shared [scope:shared,type:contract] (static)',
      '@repo/notifications-data-access [type:data-access-api] may not depend on @repo/retention-data-access [scope:retention,type:data-access-api] (static)',
      'web [type:app-web] may not depend on @repo/notifications-data-access [scope:notifications,type:data-access-api] (static)',
    ],
  );
});

// The moderation libraries hold the one dictionary judgement both API apps apply (docs/architecture/decisions/infra.md
// infra.arch.code-unit). The rules stay off the database, and neither library reaches the member's account.
test('the moderation libraries stay in their domain, and only the API apps may use the data access', () => {
  assert.deepEqual(
    tagBoundaryViolations(
      graph({
        edges: [
          ...WORKSPACE_EDGES,
          ['@repo/moderation-util', '@repo/database'],
          ['@repo/moderation-data-access', '@repo/account-data-access'],
          ['web', '@repo/moderation-data-access'],
        ],
      }),
    ),
    [
      '@repo/moderation-data-access [scope:moderation] may not depend on @repo/account-data-access [scope:account,type:data-access-api] (static)',
      '@repo/moderation-data-access [type:data-access-api] may not depend on @repo/account-data-access [scope:account,type:data-access-api] (static)',
      '@repo/moderation-util [type:util] may not depend on @repo/database [scope:shared,type:data-access-api] (static)',
      'web [type:app-web] may not depend on @repo/moderation-data-access [scope:moderation,type:data-access-api] (static)',
    ],
  );
});

// The safety data access holds the sanction ledger writes of the operators. The user API reads that ledger with its own
// queries, so the edge is allowed for both API apps by tag, and the library reaches neither the account nor the retention
// domain: the app joins them in its transaction.
test('the safety data access stays in its domain, and no Web app may use it', () => {
  assert.deepEqual(
    tagBoundaryViolations(
      graph({
        edges: [
          ...WORKSPACE_EDGES,
          ['@repo/safety-util', '@repo/database'],
          ['@repo/safety-data-access', '@repo/account-data-access'],
          ['@repo/safety-data-access', '@repo/retention-data-access'],
          ['web', '@repo/safety-data-access'],
        ],
      }),
    ),
    [
      '@repo/safety-data-access [scope:safety] may not depend on @repo/account-data-access [scope:account,type:data-access-api] (static)',
      '@repo/safety-data-access [scope:safety] may not depend on @repo/retention-data-access [scope:retention,type:data-access-api] (static)',
      '@repo/safety-data-access [type:data-access-api] may not depend on @repo/account-data-access [scope:account,type:data-access-api] (static)',
      '@repo/safety-data-access [type:data-access-api] may not depend on @repo/retention-data-access [scope:retention,type:data-access-api] (static)',
      '@repo/safety-util [type:util] may not depend on @repo/database [scope:shared,type:data-access-api] (static)',
      'web [type:app-web] may not depend on @repo/safety-data-access [scope:safety,type:data-access-api] (static)',
    ],
  );
});

// The user API writes the nickname copies of its own members, so the library of the operator's replacement is for the
// backoffice alone (docs/architecture/decisions/infra.md infra.arch.code-unit).
test('the matching data access stays in its domain, and only the backoffice API may use it', () => {
  assert.deepEqual(
    tagBoundaryViolations(
      graph({
        edges: [
          ...WORKSPACE_EDGES,
          ['@repo/matching-data-access', '@repo/account-data-access'],
          ['api', '@repo/matching-data-access'],
          ['backoffice-web', '@repo/matching-data-access'],
        ],
      }),
    ),
    [
      '@repo/matching-data-access [scope:matching] may not depend on @repo/account-data-access [scope:account,type:data-access-api] (static)',
      '@repo/matching-data-access [type:data-access-api] may not depend on @repo/account-data-access [scope:account,type:data-access-api] (static)',
      'api [scope:user] may not depend on @repo/matching-data-access [scope:matching,type:data-access-api] (static)',
      'backoffice-web [type:app-web] may not depend on @repo/matching-data-access [scope:matching,type:data-access-api] (static)',
    ],
  );
});

// The support library is the one place of the ticket status rules both API apps apply (docs/architecture/decisions/infra.md
// infra.arch.code-unit). An app joins it with the notifications writer; the two libraries do not know each other.
test('the support data-access library may use the database package only, and only the API apps may use it', () => {
  assert.deepEqual(
    tagBoundaryViolations(
      graph({
        edges: [
          ...WORKSPACE_EDGES,
          ['@repo/support-data-access', '@repo/notifications-data-access'],
          ['@repo/support-data-access', '@repo/shared'],
          ['web', '@repo/support-data-access'],
        ],
      }),
    ),
    [
      '@repo/support-data-access [scope:support] may not depend on @repo/notifications-data-access [scope:notifications,type:data-access-api] (static)',
      '@repo/support-data-access [scope:support] may not depend on @repo/shared [scope:shared,type:contract] (static)',
      '@repo/support-data-access [type:data-access-api] may not depend on @repo/notifications-data-access [scope:notifications,type:data-access-api] (static)',
      'web [type:app-web] may not depend on @repo/support-data-access [scope:support,type:data-access-api] (static)',
    ],
  );
});

// The account library reads members for the backoffice API. The account contract shares its scope, not its type: a contract never
// reaches the library, so no Web gets the database through it.
test('the account data-access library may use its contract and the database, and no Web or contract may use it', () => {
  assert.deepEqual(
    tagBoundaryViolations(
      graph({
        edges: [
          ...WORKSPACE_EDGES,
          ['@repo/account-data-access', '@repo/shared'],
          ['@repo/account-contract', '@repo/account-data-access'],
          ['web', '@repo/account-data-access'],
          ['backoffice-web', '@repo/account-data-access'],
        ],
      }),
    ),
    [
      '@repo/account-contract [type:contract] may not depend on @repo/account-data-access [scope:account,type:data-access-api] (static)',
      '@repo/account-data-access [scope:account] may not depend on @repo/shared [scope:shared,type:contract] (static)',
      'backoffice-web [type:app-web] may not depend on @repo/account-data-access [scope:account,type:data-access-api] (static)',
      'web [type:app-web] may not depend on @repo/account-data-access [scope:account,type:data-access-api] (static)',
    ],
  );
});

test('the shared package may use the account and profile contracts and nothing else of those scopes', () => {
  assert.deepEqual(
    tagBoundaryViolations(
      graph({ edges: [...WORKSPACE_EDGES, ['@repo/shared', '@repo/profile-util']] }),
    ),
    [
      '@repo/shared [scope:shared] may not depend on @repo/profile-util [scope:profile,type:util] (static)',
      '@repo/shared [type:contract] may not depend on @repo/profile-util [scope:profile,type:util] (static)',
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

test('a tag the constraints do not name and a second tag of an axis fail', () => {
  // A new app type with no row would otherwise leave the app free to depend on another app of its scope.
  const withAdmin = graph({
    tags: { ...TAGS, 'admin-web': ['scope:backoffice', 'type:app-admin'] },
    edges: [...WORKSPACE_EDGES, ['admin-web', 'backoffice-api']],
  });
  assert.deepEqual(tagBoundaryViolations(withAdmin), [
    'admin-web has the tag type:app-admin, which the tag constraints do not name',
  ]);
  assert.deepEqual(
    tagBoundaryViolations(graph({ tags: { ...TAGS, e2e: ['scope:e2e', 'type:e2ee'] } })),
    ['e2e has the tag type:e2ee, which the tag constraints do not name'],
  );
  assert.deepEqual(
    tagBoundaryViolations(
      graph({ tags: { ...TAGS, '@repo/legal-util': ['scope:legl', 'type:util'] } }),
    ),
    [
      '@repo/legal-util has the tag scope:legl, which the tag constraints do not name',
      'api [scope:user] may not depend on @repo/legal-util [scope:legl,type:util] (static)',
      'backoffice-api [scope:backoffice] may not depend on @repo/legal-util [scope:legl,type:util] (static)',
      'backoffice-web [scope:backoffice] may not depend on @repo/legal-util [scope:legl,type:util] (static)',
      'web [scope:user] may not depend on @repo/legal-util [scope:legl,type:util] (static)',
    ],
  );
  assert.deepEqual(
    tagBoundaryViolations(
      graph({
        tags: { ...TAGS, '@repo/legal-util': ['scope:legal', 'type:util', 'type:contract'] },
      }),
    ),
    ['@repo/legal-util has more than one type:* tag (type:util,type:contract)'],
  );
});

test('the safety contract depends on nothing outside its scope but the account contract, and the account contract may not depend on it', () => {
  assert.deepEqual(
    tagBoundaryViolations(
      graph({
        edges: [
          ...WORKSPACE_EDGES,
          ['backoffice-api', '@repo/safety-contract'],
          ['@repo/safety-contract', '@repo/account-contract'],
          ['@repo/safety-contract', '@repo/database'],
          ['@repo/safety-contract', '@repo/shared'],
          ['@repo/safety-contract', '@repo/profile-contract'],
          ['@repo/account-contract', '@repo/safety-contract'],
        ],
      }),
    ),
    [
      '@repo/account-contract [scope:account] may not depend on @repo/safety-contract [scope:safety,type:contract] (static)',
      '@repo/safety-contract [scope:safety] may not depend on @repo/profile-contract [scope:profile,type:contract] (static)',
      '@repo/safety-contract [scope:safety] may not depend on @repo/shared [scope:shared,type:contract] (static)',
      '@repo/safety-contract [type:contract] may not depend on @repo/database [scope:shared,type:data-access-api] (static)',
    ],
  );
});

test('the notifications contract serves both API apps and both Web apps and depends on nothing outside its scope', () => {
  assert.deepEqual(
    tagBoundaryViolations(
      graph({
        edges: [
          ...WORKSPACE_EDGES,
          ...['api', 'backoffice-api', 'web', 'backoffice-web'].map((app) => [
            app,
            '@repo/notifications-contract',
          ]),
          ['@repo/notifications-contract', '@repo/account-contract'],
          ['@repo/notifications-contract', '@repo/database'],
          ['@repo/notifications-contract', '@repo/shared'],
          ['@repo/safety-contract', '@repo/notifications-contract'],
        ],
      }),
    ),
    [
      '@repo/notifications-contract [scope:notifications] may not depend on @repo/account-contract [scope:account,type:contract] (static)',
      '@repo/notifications-contract [scope:notifications] may not depend on @repo/shared [scope:shared,type:contract] (static)',
      '@repo/notifications-contract [type:contract] may not depend on @repo/database [scope:shared,type:data-access-api] (static)',
      '@repo/safety-contract [scope:safety] may not depend on @repo/notifications-contract [scope:notifications,type:contract] (static)',
    ],
  );
});

test('a project named like a domain contract or util library carries that type', () => {
  assert.deepEqual(neutralLibraryViolations(graph(), readManifests()), []);
  const names = graph({
    tags: {
      ...TAGS,
      '@repo/legal-util': ['scope:legal', 'type:contract'],
      '@repo/chat-contract': ['scope:shared', 'type:data-access-api'],
    },
  });
  assert.deepEqual(neutralLibraryViolations(names, readManifests()), [
    '@repo/chat-contract is named like a contract library but has no type:contract tag',
    '@repo/legal-util is named like a util library but has no type:util tag',
  ]);
});

test('a renderer-neutral library depends on zod and workspace projects only', () => {
  const withReact = readManifests({
    ...MANIFESTS,
    '@repo/legal-util': {
      dependencies: { '@repo/legal-contract': 'workspace:*', react: '^19' },
      peerDependencies: { 'react-dom': '^19' },
      optionalDependencies: { next: '^16' },
      devDependencies: { vitest: '^4' },
    },
  });
  assert.deepEqual(neutralLibraryViolations(graph(), withReact), [
    '@repo/legal-util [type:util] may not depend on the external package next (optionalDependencies; renderer-neutral libraries use zod and workspace projects only)',
    '@repo/legal-util [type:util] may not depend on the external package react (dependencies; renderer-neutral libraries use zod and workspace projects only)',
    '@repo/legal-util [type:util] may not depend on the external package react-dom (peerDependencies; renderer-neutral libraries use zod and workspace projects only)',
  ]);
  // Apps and other types are not renderer-neutral: their external dependencies are not judged here.
  assert.ok(MANIFESTS.web.dependencies.react);
});

test('dependency edges to external packages are not judged by the tag constraints', () => {
  const withExternal = graph();
  withExternal.dependencies['@repo/legal-contract'].push({
    source: '@repo/legal-contract',
    target: 'npm:zod',
    type: 'static',
  });
  assert.deepEqual(tagBoundaryViolations(withExternal), []);
});

// Domain data-access libraries (docs/architecture/decisions/infra.md `infra.arch.code-unit`): the first one comes with
// the change that first uses it, so these cases add synthetic ones to the workspace graph.
const DATA_ACCESS_TAGS = {
  ...TAGS,
  '@repo/legal-data-access': ['scope:legal', 'type:data-access-api'],
  '@repo/profile-data-access': ['scope:profile', 'type:data-access-api'],
  '@repo/account-data-access': ['scope:account', 'type:data-access-api'],
};
const DATA_ACCESS_EDGES = [
  ...WORKSPACE_EDGES,
  ...['@repo/database', '@repo/legal-contract', '@repo/legal-util', ...tooling].map((target) => [
    '@repo/legal-data-access',
    target,
  ]),
  ...['@repo/database', '@repo/profile-contract', '@repo/profile-util', ...tooling].map(
    (target) => ['@repo/profile-data-access', target],
  ),
  ...[
    '@repo/database',
    '@repo/account-contract',
    '@repo/profile-contract',
    '@repo/legal-contract',
    ...tooling,
  ].map((target) => ['@repo/account-data-access', target]),
  ...['api', 'backoffice-api'].map((app) => [app, '@repo/legal-data-access']),
];
const DATA_ACCESS_MANIFESTS = {
  ...MANIFESTS,
  '@repo/database': { dependencies: { '@prisma/client': '^7', pg: '^8' } },
  '@repo/legal-data-access': {
    dependencies: {
      '@repo/database': 'workspace:*',
      '@repo/legal-contract': 'workspace:*',
      '@repo/legal-util': 'workspace:*',
      zod: '^4',
    },
  },
};
const dataAccessGraph = ({ edges = DATA_ACCESS_EDGES, tags = DATA_ACCESS_TAGS } = {}) =>
  graph({ edges, tags });

test('a domain data-access library may use the database package and its own contract and rules', () => {
  assert.deepEqual(
    projectGraphBoundaryViolations(dataAccessGraph(), readManifests(DATA_ACCESS_MANIFESTS)),
    [],
  );
  // The account scope row opens the profile and Legal contracts to the account data-access library as well.
  assert.deepEqual(tagBoundaryViolations(dataAccessGraph()), []);
});

test('a domain data-access library that depends on another domain data-access library fails both rows', () => {
  assert.deepEqual(
    tagBoundaryViolations(
      dataAccessGraph({
        edges: [
          ...DATA_ACCESS_EDGES,
          ['@repo/legal-data-access', '@repo/profile-data-access'],
          ['@repo/account-data-access', '@repo/legal-data-access'],
        ],
      }),
    ),
    [
      '@repo/account-data-access [scope:account] may not depend on @repo/legal-data-access [scope:legal,type:data-access-api] (static)',
      '@repo/account-data-access [type:data-access-api] may not depend on @repo/legal-data-access [scope:legal,type:data-access-api] (static)',
      '@repo/legal-data-access [scope:legal] may not depend on @repo/profile-data-access [scope:profile,type:data-access-api] (static)',
      '@repo/legal-data-access [type:data-access-api] may not depend on @repo/profile-data-access [scope:profile,type:data-access-api] (static)',
    ],
  );
});

test('a domain data-access library that depends on an app or the shared package fails', () => {
  assert.deepEqual(
    tagBoundaryViolations(
      dataAccessGraph({
        edges: [
          ...DATA_ACCESS_EDGES,
          ['@repo/legal-data-access', 'backoffice-api'],
          ['@repo/legal-data-access', '@repo/shared'],
        ],
      }),
    ),
    [
      '@repo/legal-data-access [scope:legal] may not depend on @repo/shared [scope:shared,type:contract] (static)',
      '@repo/legal-data-access [scope:legal] may not depend on backoffice-api [scope:backoffice,type:app-api] (static)',
      '@repo/legal-data-access [type:data-access-api] may not depend on backoffice-api [scope:backoffice,type:app-api] (static)',
    ],
  );
});

test('a domain contract or util library that depends on the database package fails the type constraint', () => {
  assert.deepEqual(
    tagBoundaryViolations(
      graph({
        edges: [
          ...WORKSPACE_EDGES,
          ['@repo/legal-contract', '@repo/database'],
          ['@repo/profile-util', '@repo/database'],
        ],
      }),
    ),
    [
      '@repo/legal-contract [type:contract] may not depend on @repo/database [scope:shared,type:data-access-api] (static)',
      '@repo/profile-util [type:util] may not depend on @repo/database [scope:shared,type:data-access-api] (static)',
    ],
  );
});

test('a domain data-access library depends on zod and workspace projects only', () => {
  const withNest = readManifests({
    ...DATA_ACCESS_MANIFESTS,
    '@repo/legal-data-access': {
      dependencies: { '@repo/database': 'workspace:*', '@nestjs/common': '^11', zod: '^4' },
      peerDependencies: { '@prisma/client': '^7' },
      optionalDependencies: { 'class-validator': '^0.14' },
      devDependencies: { vitest: '^4' },
    },
  });
  assert.deepEqual(dataAccessLibraryViolations(dataAccessGraph(), withNest), [
    '@repo/legal-data-access [type:data-access-api] may not depend on the external package @nestjs/common (dependencies; domain data-access libraries use zod and workspace projects only)',
    '@repo/legal-data-access [type:data-access-api] may not depend on the external package @prisma/client (peerDependencies; domain data-access libraries use zod and workspace projects only)',
    '@repo/legal-data-access [type:data-access-api] may not depend on the external package class-validator (optionalDependencies; domain data-access libraries use zod and workspace projects only)',
  ]);
  // The database package has the same type but not the name: its Prisma client dependency is not judged here.
  assert.deepEqual(
    dataAccessLibraryViolations(dataAccessGraph(), readManifests(DATA_ACCESS_MANIFESTS)),
    [],
  );
});

test('a project named like a domain data-access library carries type:data-access-api', () => {
  assert.deepEqual(
    dataAccessLibraryViolations(
      dataAccessGraph({
        tags: { ...DATA_ACCESS_TAGS, '@repo/legal-data-access': ['scope:legal', 'type:util'] },
      }),
      readManifests(DATA_ACCESS_MANIFESTS),
    ),
    [
      '@repo/legal-data-access is named like a data-access library but has no type:data-access-api tag',
    ],
  );
  // The name must end with -data-access: a longer name is not a data-access library.
  assert.deepEqual(
    dataAccessLibraryViolations(
      dataAccessGraph({
        tags: {
          ...DATA_ACCESS_TAGS,
          '@repo/legal-data-access-fixtures': ['scope:legal', 'type:util'],
        },
      }),
      readManifests(DATA_ACCESS_MANIFESTS),
    ),
    [],
  );
});

test('only the database package carries the scope:shared + type:data-access-api set', () => {
  assert.deepEqual(SHARED_DATA_ACCESS_PROJECTS, ['@repo/database']);
  const withSecond = dataAccessGraph({
    tags: {
      ...DATA_ACCESS_TAGS,
      '@repo/cache': ['scope:shared', 'type:data-access-api'],
      '@repo/legal-data-access': ['scope:shared', 'type:data-access-api'],
    },
  });
  assert.deepEqual(dataAccessLibraryViolations(withSecond, readManifests(DATA_ACCESS_MANIFESTS)), [
    '@repo/cache carries scope:shared + type:data-access-api, which only @repo/database may carry',
    '@repo/legal-data-access carries scope:shared + type:data-access-api, which only @repo/database may carry',
  ]);
  assert.ok(
    projectGraphBoundaryViolations(withSecond, readManifests(DATA_ACCESS_MANIFESTS)).includes(
      '@repo/cache carries scope:shared + type:data-access-api, which only @repo/database may carry',
    ),
  );
});
