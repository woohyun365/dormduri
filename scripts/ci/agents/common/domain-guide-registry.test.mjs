import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';

import {
  discoverContextPack,
  listDomainGuides,
} from '../../../agents/common/domain-guide-registry.mjs';
import { buildTaskEnvelope } from '../../../agents/common/intake-policy.mjs';

const repoRoot = resolve(import.meta.dirname, '../../../..');
const fixtures = JSON.parse(
  readFileSync(
    resolve(repoRoot, 'scripts/ci/agents/common/fixtures/agent-intake-cases.json'),
    'utf8',
  ),
);

const legalEvidence = [
  { path: 'docs/policies/legal-basis.md' },
  { path: 'apps/web/src/screens/legal/LegalDocumentScreen.tsx' },
  { path: 'apps/web/src/app/api/legal/documents/active-bundle/route.ts' },
  { path: 'apps/api/src/compliance/legal/legal.controller.ts' },
  { path: 'packages/shared/src/backoffice/legal/contract.ts' },
  { path: 'apps/web/src/screens/legal/LegalDocumentScreen.test.tsx' },
];

test('discovers policy, FE, BFF, BE, shared contract, and test candidates for Legal analysis', () => {
  for (const { path } of legalEvidence) {
    assert.equal(readFileSync(resolve(repoRoot, path), 'utf8').length > 0, true, path);
  }
  const fixture = fixtures.find(({ id }) => id === 'legal-analysis');
  const envelope = buildTaskEnvelope({ request: fixture.request });
  const context = discoverContextPack({ envelope, repositoryEvidence: legalEvidence });
  const domains = new Set(context.domainCandidates.map(({ domain }) => domain));

  for (const domain of ['legal-policy', 'frontend', 'bff', 'backend', 'test']) {
    assert.equal(domains.has(domain), true, domain);
  }
  assert.equal(domains.has('shared-contract'), true);
  assert.deepEqual(context.selectedGuides, []);
  assert.deepEqual(context.gaps, []);
});

test('loads core, one primary guide, and evidence-selected cross-cutting lenses for a Plan', () => {
  const envelope = buildTaskEnvelope({ request: 'Legal Web 개선 계획을 작성해줘.' });
  const context = discoverContextPack({ envelope, repositoryEvidence: legalEvidence });

  assert.deepEqual(
    context.selectedGuides.map(({ owner }) => owner),
    ['plan-authoring-core', 'frontend', 'security-privacy'],
  );
  assert.equal(context.limits.primaryGuide, 1);
  assert.equal(context.limits.crossCuttingGuides, 2);
  assert.equal(
    context.selectedGuides.every(({ selectionReason }) => selectionReason.length > 0),
    true,
  );
});

test('keeps a simple direct lookup on the direct path without loading authoring guides', () => {
  const fixture = fixtures.find(({ id }) => id === 'direct-path');
  const envelope = buildTaskEnvelope({ request: fixture.request });
  const context = discoverContextPack({
    envelope,
    repositoryEvidence: [{ path: 'AGENTS.md', kind: 'changed-file' }],
  });

  assert.equal(envelope.recommendedPath, 'direct');
  assert.deepEqual(context.selectedGuides, []);
  assert.deepEqual(context.domainCandidates, []);
  assert.equal(context.sources.length, 1);
});

test('fails closed on equal primary-owner evidence instead of selecting arbitrarily', () => {
  const envelope = buildTaskEnvelope({ request: '회원 흐름 개선 계획을 작성해줘.' });
  const context = discoverContextPack({
    envelope,
    repositoryEvidence: [
      { path: 'apps/web/src/auth/index.ts', kind: 'changed-file' },
      { path: 'apps/api/src/user/auth/auth.module.ts', kind: 'changed-file' },
    ],
  });

  assert.deepEqual(
    context.selectedGuides.map(({ owner }) => owner),
    ['plan-authoring-core', 'security-privacy'],
  );
  assert.equal(
    context.selectedGuides.some(({ owner }) => owner === 'frontend'),
    false,
  );
  assert.equal(
    context.selectedGuides.some(({ owner }) => owner === 'backend'),
    false,
  );
  assert.match(context.gaps.join(' '), /primary-domain-conflict/u);
});

test('bounds cross-cutting selection and retains freshness and conflict metadata', () => {
  const envelope = buildTaskEnvelope({
    request: 'Auth provider 배포 계획을 작성해줘.',
    requiredEvidence: ['external-owner'],
    domainCandidates: [
      { domain: 'backend', confidence: 'high', evidence: ['apps/api/src/user/auth'] },
      { domain: 'auth', confidence: 'high', evidence: ['request term: Auth'] },
      { domain: 'provider', confidence: 'medium', evidence: ['request term: provider'] },
    ],
  });
  const context = discoverContextPack({
    envelope,
    crossCuttingLimit: 1,
    repositoryEvidence: [
      {
        path: 'https://example.com/provider-docs',
        kind: 'external-source',
        reason: 'Provider behavior requires external verification.',
      },
    ],
  });

  assert.deepEqual(
    context.selectedGuides.map(({ owner }) => owner),
    ['plan-authoring-core', 'backend', 'security-privacy'],
  );
  assert.equal(context.sources[0].freshness, 'unverified');
  assert.equal(context.sources[0].verifiedAt, null);
  assert.match(context.gaps.join(' '), /external-source-unverified/u);
  assert.equal(Object.isFrozen(context), true);
  assert.equal(Object.isFrozen(context.selectedGuides), true);
});

test('rejects unsafe paths, malformed freshness, and unbounded cross-cutting limits', () => {
  const envelope = buildTaskEnvelope({ request: 'Infra 계획을 작성해줘.' });

  assert.throws(
    () => discoverContextPack({ envelope, repositoryEvidence: [{ path: '../secret.env' }] }),
    /stay inside the repository/u,
  );
  assert.throws(
    () =>
      discoverContextPack({
        envelope,
        repositoryEvidence: [{ path: 'infra/README.md', verifiedAt: 'not-a-date' }],
      }),
    /verifiedAt must be/u,
  );
  assert.throws(
    () =>
      discoverContextPack({
        envelope,
        repositoryEvidence: [{ path: 'http://example.com/docs', kind: 'external-source' }],
      }),
    /must use HTTPS/u,
  );
  assert.throws(
    () =>
      discoverContextPack({
        envelope,
        repositoryEvidence: [{ path: 'infra/README.md', evidenceRole: 'verdict' }],
      }),
    /Unsupported evidenceRole/u,
  );
  assert.throws(() => discoverContextPack({ envelope, crossCuttingLimit: 3 }), /between 0 and 2/u);
});

test('registry is advisory, exposes only tracked guides, and imports no execution surface', () => {
  const source = readFileSync(
    resolve(repoRoot, 'scripts/agents/common/domain-guide-registry.mjs'),
    'utf8',
  );
  const guides = listDomainGuides();

  assert.equal(guides.length, 6);
  assert.equal(
    guides.every(({ path }) => path.startsWith('docs/development/agent-workflows/')),
    true,
  );
  assert.doesNotMatch(source, /node:child_process|spawn_agent|exec_command|fetch\s*\(/u);
  assert.doesNotMatch(source, /routing-policy|orchestration-policy/u);
});

// #1085 and #1120 (KNU-CFG 14① goal 7): the registry reads the repository binding document. The paths of
// `repo-structure.shared-contract` are the shared contract (domain, evidence kind `contract`, owner); the paths of the
// infrastructure keys (`infra-runtime`, `infra-scripts`, `db-ops`, `obs-config`) are infrastructure only, so an app's
// `docker/` directory is not that app's frontend or backend. A repository without the binding document or the row keeps
// the prefix rules (`packages/shared/`), and no `scripts/infra/` prefix is read.
const classify = (paths, options = {}) => {
  const envelope = buildTaskEnvelope({ request: '변경 경로의 소유자를 알려줘.' });
  const context = discoverContextPack({
    envelope,
    repositoryEvidence: paths.map((path) => ({ path })),
    ...options,
  });
  return Object.fromEntries(
    context.sources.map(({ path, kind, owner }) => [
      path,
      {
        kind,
        owner,
        domains: context.domainCandidates
          .filter(({ evidence }) => evidence.includes(`${kind}: ${path}`))
          .map(({ domain }) => domain)
          .sort(),
      },
    ]),
  );
};
function bindingRepository(t, binding, files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'domain-guide-binding-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const documents = {
    ...(binding === undefined
      ? {}
      : { 'docs/development/agent-workflows/domain/knu-binding.md': binding }),
    ...files,
  };
  for (const [relativePath, text] of Object.entries(documents)) {
    const path = join(root, relativePath);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  return root;
}

test('the binding shared-contract paths are the shared contract (#1085)', () => {
  const sources = classify([
    'packages/legal/contract/src/legal-document.ts',
    'packages/legal/util/src/edition.ts',
    'packages/shared/src/sample/index.ts',
    'packages/database/src/index.ts',
  ]);
  // A Legal path also names the legal-policy domain by its word, as before.
  for (const [path, domains] of [
    ['packages/legal/contract/src/legal-document.ts', ['legal-policy', 'shared-contract']],
    ['packages/legal/util/src/edition.ts', ['legal-policy', 'shared-contract']],
    ['packages/shared/src/sample/index.ts', ['shared-contract']],
  ])
    assert.deepEqual(sources[path], { kind: 'contract', owner: 'shared-contract', domains }, path);
  assert.deepEqual(sources['packages/database/src/index.ts'], {
    kind: 'changed-file',
    owner: 'repository',
    domains: [],
  });
});

test('a repository without the binding document or its row keeps the prefix rules (#1085)', (t) => {
  const paths = [
    'packages/legal/contract/src/legal-document.ts',
    'packages/shared/src/sample/index.ts',
  ];
  for (const root of [
    bindingRepository(t),
    bindingRepository(
      t,
      '| 키 | 값 |\n| --- | --- |\n| `repo-structure.be-src` | `apps/api/src/**` |\n',
    ),
  ]) {
    const sources = classify(paths, { root });
    assert.deepEqual(sources[paths[0]], {
      kind: 'changed-file',
      owner: 'repository',
      domains: ['legal-policy'],
    });
    assert.deepEqual(sources[paths[1]], {
      kind: 'contract',
      owner: 'shared-contract',
      domains: ['shared-contract'],
    });
  }
});

test('the binding infrastructure paths are infrastructure only, and scripts/infra is not a prefix (#1120)', () => {
  const sources = classify([
    'apps/web/docker/Dockerfile',
    'apps/api/docker/entrypoint.sh',
    'apps/backoffice-api/docker/Dockerfile',
    'docker-compose.dev.yml',
    'infra/user-host/compose.yml',
    'infra/database/scripts/apply-grants.sh',
    'infra/observability/alloy/config.alloy',
    'infra/user-host/test/compose.test.mjs',
    '.github/workflows/ci.yml',
    'apps/web/src/main/page.tsx',
    'apps/api/src/sample/sample.controller.ts',
    'scripts/infra/legacy.mjs',
  ]);
  for (const path of [
    'apps/web/docker/Dockerfile',
    'apps/api/docker/entrypoint.sh',
    'apps/backoffice-api/docker/Dockerfile',
    'docker-compose.dev.yml',
    'infra/user-host/compose.yml',
    'infra/database/scripts/apply-grants.sh',
  ])
    assert.deepEqual(
      sources[path],
      { kind: 'changed-file', owner: 'infrastructure', domains: ['infrastructure'] },
      path,
    );
  // An observability path also names the operations domain by its word, as before.
  assert.deepEqual(sources['infra/observability/alloy/config.alloy'], {
    kind: 'changed-file',
    owner: 'infrastructure',
    domains: ['infrastructure', 'operations'],
  });
  assert.deepEqual(sources['infra/user-host/test/compose.test.mjs'], {
    kind: 'test',
    owner: 'infrastructure',
    domains: ['infrastructure', 'test'],
  });
  assert.deepEqual(sources['.github/workflows/ci.yml'].domains, ['infrastructure']);
  assert.deepEqual(sources['apps/web/src/main/page.tsx'].domains, ['frontend']);
  assert.deepEqual(sources['apps/api/src/sample/sample.controller.ts'].domains, ['backend']);
  assert.deepEqual(sources['scripts/infra/legacy.mjs'], {
    kind: 'changed-file',
    owner: 'repository',
    domains: [],
  });
  // An app image change plans with the infrastructure guide, not as a frontend change.
  const envelope = buildTaskEnvelope({ request: '이미지 구성 개선 계획을 작성해줘.' });
  const plan = discoverContextPack({
    envelope,
    repositoryEvidence: [{ path: 'apps/web/docker/Dockerfile' }],
  });
  assert.equal(plan.selectedGuides[1]?.owner, 'infrastructure', JSON.stringify(plan.gaps));
});

test('without the binding an app docker path keeps its app domain (#1120)', (t) => {
  const sources = classify(['apps/web/docker/Dockerfile', 'scripts/infra/legacy.mjs'], {
    root: bindingRepository(t),
  });
  assert.deepEqual(sources['apps/web/docker/Dockerfile'], {
    kind: 'changed-file',
    owner: 'frontend',
    domains: ['frontend'],
  });
  assert.deepEqual(sources['scripts/infra/legacy.mjs'].domains, []);
});

// All four infrastructure keys are read with their excludes: a binding whose rows name app paths makes each one
// infrastructure, and an excluded path keeps its app domain (14① mutation sweep: the repository binding keeps these
// rows under `infra/`, where the prefix rule already says infrastructure).
test('each infrastructure key of a binding is read with its excludes (#1120)', (t) => {
  const root = bindingRepository(
    t,
    [
      '| 키 | 값 |',
      '| --- | --- |',
      '| `repo-structure.infra-runtime` | `apps/*/docker/**`. 제외: `!apps/*/docker/README.md` |',
      '| `repo-structure.infra-scripts` | `apps/*/infra-scripts/**` |',
      '| `repo-structure.db-ops` | `apps/*/db-ops/**` |',
      '| `repo-structure.obs-config` | `apps/*/otel/**` |',
      '',
    ].join('\n'),
  );
  const paths = [
    'apps/web/docker/Dockerfile',
    'apps/web/infra-scripts/build.sh',
    'apps/api/db-ops/restore.sh',
    'apps/web/otel/collector.yml',
  ];
  const sources = classify([...paths, 'apps/web/docker/README.md'], { root });
  for (const path of paths)
    assert.deepEqual(
      sources[path],
      { kind: 'changed-file', owner: 'infrastructure', domains: ['infrastructure'] },
      path,
    );
  assert.deepEqual(sources['apps/web/docker/README.md'], {
    kind: 'owner-readme',
    owner: 'frontend',
    domains: ['frontend'],
  });
});

// Review round 1 (m1-F6·m2-F2) and round 2 (u2): the registry reads the binding through the review criteria catalog, its
// one reader, so it does no I/O itself (the advisory intake contract). A catalog the loader refuses or cannot read
// (another row without a path, a pack section without a path key, the shared-contract row without a path, a directory in
// the document's place) keeps the prefix rules and names the refusal as a ContextPack gap: the advisory classification
// neither blocks a workflow nor changes without a trace. A repository without the document has no gap.
test('a review criteria catalog the loader refuses keeps the prefix rules and names the refusal as a gap (#1085)', (t) => {
  const table = (rows) => ['| 키 | 값 |', '| --- | --- |', ...rows, ''].join('\n');
  const legal = '| `repo-structure.shared-contract` | `packages/legal/contract/` |';
  const paths = ['packages/legal/contract/src/x.ts', 'packages/shared/src/sample/index.ts'];
  const gapsOf = (root) =>
    discoverContextPack({
      envelope: buildTaskEnvelope({ request: '변경 경로의 소유자를 알려줘.' }),
      repositoryEvidence: paths.map((path) => ({ path })),
      root,
    }).gaps;
  const withoutBinding = bindingRepository(t, undefined);
  const prefixRules = classify(paths, { root: withoutBinding });
  assert.deepEqual(gapsOf(withoutBinding), []);
  const refusals = [
    [
      bindingRepository(t, table([legal, '| `repo-structure.be-src` | 없음 |'])),
      /^binding-unavailable: binding-path-glob-missing: repo-structure\.be-src$/u,
    ],
    [
      bindingRepository(t, table([legal]), {
        'docs/development/agent-workflows/domain/swe-web/fe.md': '## components\n\n본문\n',
      }),
      /^binding-unavailable: criteria-path-key-missing: docs\/development\/agent-workflows\/domain\/swe-web\/fe\.md components$/u,
    ],
    [
      bindingRepository(t, table(['| `repo-structure.shared-contract` | 없음 |'])),
      /^binding-unavailable: binding-path-glob-missing: repo-structure\.shared-contract$/u,
    ],
    [
      bindingRepository(t, undefined, {
        'docs/development/agent-workflows/domain/knu-binding.md/row.md': 'not a table\n',
      }),
      /^binding-unavailable: EISDIR: /u,
    ],
  ];
  for (const [root, gap] of refusals) {
    assert.deepEqual(classify(paths, { root }), prefixRules, root);
    const gaps = gapsOf(root);
    assert.equal(gaps.length, 1, root);
    assert.match(gaps[0], gap, root);
  }
});
