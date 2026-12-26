import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

// The product modules that agent code (the agent workflow scripts, their tests and the host hooks) imports, with the names
// it imports. Agent code is owned by the agent workflow lane and moves to its own bundle later; until then a product change
// must keep these paths and export names, or tell that lane first. scripts/agents/common/evidence-selector.mjs also loads
// the policy test list module and the CI classifier module by path at run time and calls their functions below (the CI
// lane adapter of its run plan, Owner S6PR-Q16).
const AGENT_IMPORTED_PRODUCT_MODULES = {
  'scripts/artifacts/paths.mjs': ['readableEvidencePath', 'resolveArtifactPath'],
  'scripts/artifacts/workspace-layout.mjs': [
    'loadWorkspaceLayout',
    'planDirectoryPlace',
    'planUnitRule',
    'unitWorkDirectory',
    'workspaceRoot',
  ],
  'scripts/ci/lanes/repo-policy-test-files.mjs': ['discoverScriptTests'],
  'scripts/ci/lifecycle/area-criteria-check.mjs': ['parseExemptionTable'],
  'scripts/ci/lifecycle/policy-first-check.mjs': [
    'PATH_DOMAINS_FILE',
    'createPathTable',
    'parsePathDomains',
    'policyPath',
  ],
};
const RUNTIME_LOADED = {
  // The CI target list of a change (evidence-selector ci-targets).
  'scripts/ci/lanes/ci-plan.mjs': ['planComparison'],
  'scripts/ci/lanes/classify-changes.mjs': ['classifyChanges'],
  'scripts/ci/lanes/repo-policy-test-files.mjs': ['discoverScriptTests', 'testSuite'],
};

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const AGENT_CODE = /^(?:scripts\/agents|scripts\/ci\/agents|\.claude|\.codex|\.agents)\//u;
const IMPORT = /import\s+(?:(\{[^}]*\})|\*\s+as\s+\w+|\w+)\s+from\s+['"](\.{1,2}\/[^'"]+)['"]/gsu;

function agentImports() {
  const files = execFileSync(
    'git',
    ['ls-files', 'scripts/agents', 'scripts/ci/agents', '.claude', '.codex', '.agents'],
    { cwd: repoRoot, encoding: 'utf8' },
  )
    .split('\n')
    .filter((path) => /\.(?:mjs|cjs|js|ts)$/u.test(path));
  const imports = {};
  for (const file of files)
    for (const match of readFileSync(resolve(repoRoot, file), 'utf8').matchAll(IMPORT)) {
      const target = relative(repoRoot, resolve(repoRoot, dirname(file), match[2]))
        .split(sep)
        .join('/');
      if (AGENT_CODE.test(target) || !target.startsWith('scripts/')) continue;
      const names = match[1]
        ? match[1]
            .slice(1, -1)
            .split(',')
            .map((name) => name.trim().split(/\s+as\s+/u)[0])
            .filter(Boolean)
        : ['*'];
      imports[target] = [...new Set([...(imports[target] ?? []), ...names])].sort();
    }
  return imports;
}

test('agent code imports exactly the listed product modules and names', () => {
  assert.deepEqual(
    agentImports(),
    Object.fromEntries(
      Object.entries(AGENT_IMPORTED_PRODUCT_MODULES).map(([path, names]) => [
        path,
        [...names].sort(),
      ]),
    ),
  );
  const selector = readFileSync(
    resolve(repoRoot, 'scripts/agents/common/evidence-selector.mjs'),
    'utf8',
  );
  for (const [path, names] of Object.entries(RUNTIME_LOADED)) {
    assert.ok(selector.includes(`'${path}'`), path);
    for (const name of names) assert.ok(selector.includes(`.${name}(`), name);
  }
});

test('every product module that agent code imports keeps its path and exports', async () => {
  for (const [path, names] of [
    ...Object.entries(AGENT_IMPORTED_PRODUCT_MODULES),
    ...Object.entries(RUNTIME_LOADED),
  ]) {
    const module = await import(pathToFileURL(resolve(repoRoot, path)).href);
    for (const name of names)
      assert.notEqual(module[name], undefined, `${path} no longer exports ${name}`);
  }
});
