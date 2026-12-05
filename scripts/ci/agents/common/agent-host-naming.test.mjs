import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { discoverScriptTests } from '../../lanes/repo-policy-test-files.mjs';

const root = resolve(import.meta.dirname, '../../../..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const manifest = JSON.parse(read('package.json'));
const neutral = [
  'intake-policy',
  'domain-guide-registry',
  'plan-readiness-policy',
  'cross-model-handoff',
];
const codexTests = [
  'child-task-contract',
  'model-profiles',
  'orchestration-policy',
  'routing-policy',
  'session-preflight',
  'subagent-lifecycle-contract',
  'intake-baseline',
  'intake-integration',
  'git-status',
];
function files(directory) {
  return readdirSync(resolve(root, directory), { withFileTypes: true }).flatMap((entry) => {
    const path = `${directory}/${entry.name}`;
    return entry.isDirectory() ? files(path) : [path];
  });
}
// A package alias calls the dispatcher with its own name (`node scripts/htyc.mjs <name>`); the dispatcher table holds
// the module and fixed arguments it runs, so the alias's command is that direct run.
async function packageCommands() {
  const aliases = Object.entries(manifest.scripts).filter(([, command]) =>
    command.startsWith('node scripts/htyc.mjs '),
  );
  for (const [name, command] of aliases)
    assert.equal(command, `node scripts/htyc.mjs ${name}`, `${name} calls the dispatcher by name`);
  const { SUBCOMMANDS } = await import('../../../htyc.mjs');
  return Object.fromEntries(
    Object.entries(manifest.scripts).map(([name, command]) => {
      const sub = SUBCOMMANDS[/^node scripts\/htyc\.mjs (\S+)$/u.exec(command)?.[1]];
      return [name, sub ? ['node', sub.module, ...sub.args].join(' ') : command];
    }),
  );
}
test('package commands identify their host and do not preserve obsolete aliases', async () => {
  assert.equal(manifest.scripts['codex:preflight'], 'node scripts/htyc.mjs codex:preflight');
  assert.equal(manifest.scripts['codex:workflow'], 'node scripts/htyc.mjs codex:workflow');
  const commands = await packageCommands();
  assert.equal(
    commands['codex:preflight'],
    'node scripts/agents/codex/session-preflight.mjs --json',
  );
  assert.equal(commands['codex:workflow'], 'node scripts/agents/codex/workflow-entry.mjs');
  assert.equal(manifest.scripts[['agent', 'preflight'].join(':')], undefined);
  assert.equal(manifest.scripts[['agent', 'codex', 'workflow'].join(':')], undefined);
  for (const [name, command] of Object.entries(commands)) {
    const host = command.match(/scripts\/agents\/(codex|claude)\//)?.[1];
    if (host) assert.ok(name.startsWith(`${host}:`), name);
  }
  for (const [name, command] of Object.entries(commands)) {
    if (!name.startsWith('claude:')) continue;
    const entry = command.match(/scripts\/agents\/claude\/[^ ]+\.mjs/)?.[0];
    assert.ok(
      entry && existsSync(resolve(root, entry)),
      'do not advertise an unimplemented host entry',
    );
  }
  // The dispatcher's own host-named subcommands run a module of that host.
  const { SUBCOMMANDS } = await import('../../../htyc.mjs');
  for (const [name, { module }] of Object.entries(SUBCOMMANDS)) {
    const host = module.match(/^scripts\/agents\/(codex|claude)\//)?.[1];
    if (host) assert.ok(name.startsWith(`${host}:`), name);
  }
});
test('neutral modules have one common owner and no root compatibility re-export', async () => {
  for (const name of neutral) {
    assert.equal(existsSync(resolve(root, `scripts/agents/${name}.mjs`)), false);
    const module = await import(`../../../agents/common/${name}.mjs`);
    assert.ok(Object.keys(module).length, name);
  }
});
test('Codex regressions remain discoverable under host-explicit filenames', () => {
  const discovered = discoverScriptTests(root);
  for (const name of codexTests)
    assert.ok(discovered.includes(`scripts/ci/agents/codex/codex-${name}.test.mjs`), name);
  assert.ok(discovered.includes('scripts/ci/agents/claude/claude-subagent-model-routing.test.mjs'));
  assert.ok(discovered.includes('scripts/ci/agents/common/cross-host-review-bridge.test.mjs'));
});
test('fixture names identify contracts rather than temporary plan stages', () => {
  const paths = [
    ...files('scripts/agents/fixtures'),
    ...files('scripts/ci').filter((path) => path.includes('/fixtures/')),
  ];
  assert.deepEqual(
    paths.filter((path) => /(?:^|[/-])(?:phase\d+|h\d+)(?:[/.\-]|$)/iu.test(path)),
    [],
  );
  assert.ok(paths.includes('scripts/agents/fixtures/codex-preflight/disposable-preflight.mjs'));
  assert.ok(paths.includes('scripts/agents/fixtures/workflow-contract/graph-cases.json'));
  assert.ok(
    paths.includes(
      'scripts/ci/agents/claude/fixtures/claude-subagent-model-qualification-matrix.json',
    ),
  );
  assert.ok(
    paths.includes('scripts/ci/agents/common/fixtures/cross-host-review-qualification-matrix.json'),
  );
  assert.deepEqual(
    paths.filter((path) => path.endsWith(['expected', 'red', 'probes.mjs'].join('-'))),
    [],
  );
});
test('tracked instruction callers use current host commands', () => {
  for (const path of ['AGENTS.md', ...files('docs/development')].filter((path) =>
    path.endsWith('.md'),
  )) {
    const source = read(path);
    for (const retired of [
      ['agent', 'preflight'].join(':'),
      ['agent', 'codex', 'workflow'].join(':'),
    ]) {
      assert.equal(source.includes(retired), false, `${path}: ${retired}`);
    }
  }
  assert.match(read('AGENTS.md'), /codex:preflight/);
  assert.match(read('docs/development/agent-workflows/session-continuity.md'), /codex:preflight/);
});
test('renamed workflow command forwards package arguments to the actual entry', () => {
  const [binary, ...args] = (manifest.scripts['codex:workflow'] ?? '').split(' ');
  assert.equal(binary, 'node');
  const result = spawnSync(
    process.execPath,
    [...args, '--', '--request', 'API 코드 역할을 설명해줘.', '--mode', 'fresh', '--json'],
    { cwd: root, encoding: 'utf8', timeout: 10000 },
  );
  assert.equal(result.status, 0, result.stderr);
  const workflow = JSON.parse(result.stdout);
  assert.equal(workflow.host, 'codex');
  assert.equal(workflow.dispatchAuthorized, false);
});
