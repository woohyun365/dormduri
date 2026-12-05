import assert from 'node:assert/strict';
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const repoRoot = resolve(import.meta.dirname, '../../../..');
const head = 'a'.repeat(40);

function fixture(t, options = {}) {
  const root = realpathSync(mkdtempSync(resolve(tmpdir(), 'knu-session-preflight-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (path, content) => {
    mkdirSync(dirname(resolve(root, path)), { recursive: true });
    writeFileSync(resolve(root, path), content);
    return resolve(root, path);
  };
  for (const path of [
    'scripts/agents/common/plan-store.mjs',
    'scripts/artifacts/workspace-layout.mjs',
    'scripts/artifacts/workspace-layout.core.json',
    'scripts/artifacts/workspace-layout.knu.json',
  ])
    cpSync(resolve(repoRoot, path), put(path, ''));
  for (const file of ['session-preflight.mjs']) {
    mkdirSync(resolve(root, 'scripts/agents/codex'), { recursive: true });
    cpSync(
      resolve(repoRoot, 'scripts/agents/codex', file),
      resolve(root, 'scripts/agents/codex', file),
    );
  }
  put('README.md', 'public fixture file');
  const settings = { head, branch: 'fix/example', status: '', ...options };
  const stub = `#!${process.execPath}
import { appendFileSync, readFileSync } from 'node:fs';
const config = JSON.parse(readFileSync(new URL('../settings.json', import.meta.url), 'utf8'));
const args = process.argv.slice(2);
const kind = process.argv[1].split('/').pop();
const key = JSON.stringify(args);
appendFileSync(new URL('../git-calls.jsonl', import.meta.url), JSON.stringify({ args, optionalLocks: process.env.GIT_OPTIONAL_LOCKS ?? null }) + '\\n');
if (kind === 'git') {
 const known = new Map([
  [JSON.stringify(['branch','--show-current']), config.branch],
  [JSON.stringify(['rev-parse','HEAD']), config.head],
  [JSON.stringify(['status','--porcelain=v1','-z','--untracked-files=all']), config.status],
 ]);
 if (known.has(key)) { process.stdout.write(known.get(key) + (args[0] === 'status' ? '' : '\\n')); process.exit(0); }
} else { process.stderr.write('UNEXPECTED COMMAND'); process.exit(92); }
if (kind === 'git') { process.stderr.write('UNEXPECTED COMMAND'); process.exit(92); }
`;
  for (const bin of ['git']) chmodSync(put(`bin/${bin}`, stub), 0o755);
  const run = (args = ['--fresh', '--json'], ambient = process.env) => {
    put('settings.json', JSON.stringify(settings));
    const result = spawnSync(
      process.execPath,
      [resolve(root, 'scripts/agents/codex/session-preflight.mjs'), ...args],
      {
        cwd: root,
        env: { ...ambient, PATH: resolve(root, 'bin'), HOME: root, NODE_OPTIONS: '' },
        encoding: 'utf8',
        timeout: 20000,
      },
    );
    assert.ok(!result.stderr.includes('UNEXPECTED COMMAND'), result.stderr);
    return result;
  };
  const summary = (args) => {
    const r = run(args);
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  return { root, put, settings, run, summary };
}

test('fresh mode preserves JSON/text/CLI shape', (t) => {
  const f = fixture(t);
  const r = f.run(['--fresh', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const s = JSON.parse(r.stdout);
  assert.equal(s.schemaVersion, 2);
  assert.equal(s.readOnly, true);
  assert.equal(s.mode, 'fresh');
  assert.equal(s.resume, null);
  assert.equal(s.repository.root, f.root);
  assert.equal(s.repository.head, head);
  for (const field of ['stagedPaths', 'unstagedPaths', 'untrackedPaths'])
    assert.ok(Array.isArray(s.repository[field]));
  assert.ok(Array.isArray(s.activePlans));
  assert.ok(s.canonicalVerification.includes('pnpm test:repo-policy'));
  assert.match(f.run(['--fresh']).stdout, /^mode: fresh\n/u);
  for (const args of [
    ['--fresh', '--resume'],
    ['--plan', '.plans/alpha-task-plan.md'],
    ['--resume', '--plan', '../outside.md'],
    ['--resume', '--plan', 'README.md'],
  ])
    assert.notEqual(f.run(args).status, 0);
});

// Registry S62 (#601): the preflight git calls only read, so each one runs with GIT_OPTIONAL_LOCKS=0 and never takes the
// optional index lock another session's git command may need. The ambient environment does not set it here.
test('every preflight git call runs with GIT_OPTIONAL_LOCKS=0 (S62)', (t) => {
  const f = fixture(t);
  const { GIT_OPTIONAL_LOCKS: _ambient, ...ambient } = process.env;
  const r = f.run(['--fresh', '--json'], ambient);
  assert.equal(r.status, 0, r.stderr);
  const calls = readFileSync(resolve(f.root, 'git-calls.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.ok(calls.length >= 3, JSON.stringify(calls));
  assert.deepEqual(
    calls.filter(({ optionalLocks }) => optionalLocks !== '0'),
    [],
  );
});

test('missing selection, missing plan and ambiguous Plan ID do not infer authority from memory', (t) => {
  const f = fixture(t);
  const plan = '.plans/alpha-task-plan.md';
  let d = f.summary(['--resume', '--json']).resume.diagnostics;
  assert.equal(d.taskId, null);
  assert.ok(d.limitations.includes('no-selected-plan'));
  d = f.summary(['--resume', '--plan', plan, '--json']).resume.diagnostics;
  assert.ok(d.limitations.includes('selected-plan-missing'));
  for (const id of ['- Plan ID: bad_id', '- Plan ID: alpha-task\n- Plan ID: other-task']) {
    f.put(plan, `# Example\n${id}\n- Status: in-progress`);
    d = f.summary(['--resume', '--plan', plan, '--json']).resume.diagnostics;
    assert.equal(d.taskIdSource, 'unknown');
  }
});

test('preflight implementation remains read-only', () => {
  const source = readFileSync(
    resolve(repoRoot, 'scripts/agents/codex/session-preflight.mjs'),
    'utf8',
  );
  for (const mutation of [
    'writeFile',
    'appendFile',
    'mkdir',
    'rmSync',
    'unlink',
    'rename',
    'copyFile',
  ])
    assert.equal(source.includes(mutation), false, mutation);
});

const canonicalPlan = '.plans/alpha-task-plan.md';
const canonicalBody = (id = 'alpha-task', status = 'active') =>
  `# Plan\n- Plan ID: ${id}\n- Status: ${status}\n`;
const resumePlan = (path) => ['--resume', '--plan', path, '--json'];

test('canonical discovery uses only active root plans and preserves explicit nested binding', (t) => {
  const f = fixture(t);
  assert.deepEqual(f.summary(['--fresh', '--json']).activePlans, []);
  assert.ok(f.summary(['--fresh', '--json']).planDiscovery.issues.includes('missing-root'));
  f.put(canonicalPlan, canonicalBody());
  f.put('.plans/README.md', '# navigation');
  f.put('.plans/supporting/child.md', canonicalBody('child'));
  f.put('.plans/done.md', canonicalBody('done', 'completed'));
  f.put('.plans/cancelled.md', canonicalBody('cancelled', 'cancelled'));
  f.put('.plans/finished/archived.md', canonicalBody('archived'));
  let s = f.summary(['--fresh', '--json']);
  assert.deepEqual(s.activePlans, [{ path: canonicalPlan, status: 'active' }]);
  assert.equal(s.planDiscovery.complete, true);
  assert.equal(s.resume, null);
  s = f.summary(resumePlan('.plans/supporting/child.md'));
  assert.equal(s.resume.planBinding.id, 'child');
  assert.equal(s.resume.planBinding.state, 'active');
  assert.equal(s.resume.diagnostics.taskId, 'child');
});

test('canonical resume does not repair moved plan pointers', (t) => {
  const f = fixture(t);
  f.put(canonicalPlan, canonicalBody());
  let s = f.summary(resumePlan(canonicalPlan)).resume;
  assert.equal(s.planBinding.state, 'active');
  assert.deepEqual(s.plan, { path: canonicalPlan, exists: true });
  const moved = '.plans/supporting/moved.md';
  mkdirSync(resolve(f.root, '.plans/supporting'));
  renameSync(resolve(f.root, canonicalPlan), resolve(f.root, moved));
  s = f.summary(resumePlan(canonicalPlan)).resume;
  assert.equal(s.planBinding.state, 'missing');
  assert.equal(s.plan.exists, false);
  s = f.summary(resumePlan(moved)).resume;
  assert.equal(s.planBinding.state, 'active');
});

test('canonical terminal, archived, duplicate, navigation and unknown plans are not active', (t) => {
  const f = fixture(t);
  for (const status of [
    'completed',
    'cancelled',
    'superseded',
    'paused',
    'blocked',
    'proposed',
    'nonsense',
  ]) {
    f.put(canonicalPlan, canonicalBody('alpha-task', status));
    const s = f.summary(resumePlan(canonicalPlan));
    assert.ok(s.resume.diagnostics.limitations.includes('plan-not-active'), status);
    assert.deepEqual(s.activePlans, []);
  }
  for (const archived of ['.plans/finished/alpha.md', '.plans/cancelled/alpha.md']) {
    rmSync(resolve(f.root, '.plans'), { recursive: true });
    f.put(archived, canonicalBody());
    const s = f.summary(resumePlan(archived)).resume;
    assert.equal(s.planBinding.state, 'archived');
  }
  rmSync(resolve(f.root, '.plans'), { recursive: true });
  f.put(canonicalPlan, canonicalBody());
  f.put('.plans/supporting/duplicate.md', canonicalBody());
  let s = f.summary(resumePlan(canonicalPlan));
  assert.deepEqual(s.activePlans, []);
  assert.equal(s.planDiscovery.complete, false);
  assert.ok(s.planDiscovery.issues.includes('duplicate-plan-id'));
  assert.equal(s.resume.planBinding.state, 'ambiguous');
  assert.ok(s.resume.diagnostics.limitations.includes('duplicate-plan-id'));
  f.put('.plans/README.md', canonicalBody('navigation'));
  s = f.summary(resumePlan('.plans/README.md'));
  assert.equal(s.resume.planBinding.state, 'navigation');
});

test('canonical safe paths reject escapes, symlink files/owners and retain incomplete discovery reasons', (t) => {
  const f = fixture(t);
  f.put(canonicalPlan, canonicalBody());
  symlinkSync(
    f.put('outside-plan.md', canonicalBody('outside')),
    resolve(f.root, '.plans/link.md'),
  );
  for (const path of [
    '.plans/link.md',
    '.plans/../README.md',
    '.plans/supporting/../alpha-task-plan.md',
    resolve(f.root, canonicalPlan),
    '.plans',
    '.plans/not-markdown.txt',
  ]) {
    assert.notEqual(f.run(resumePlan(path)).status, 0, path);
  }
  let s = f.summary(resumePlan(canonicalPlan));
  assert.equal(s.planDiscovery.complete, false);
  assert.ok(s.planDiscovery.issues.includes('unsafe-entry'));
  assert.equal(s.resume.planBinding.state, 'unknown');
  assert.ok(s.resume.diagnostics.limitations.includes('unsafe-entry'));
  rmSync(resolve(f.root, '.plans'), { recursive: true });
  mkdirSync(resolve(f.root, 'outside-plans'));
  symlinkSync(resolve(f.root, 'outside-plans'), resolve(f.root, '.plans'));
  s = f.summary(['--fresh', '--json']);
  assert.deepEqual(s.activePlans, []);
  assert.ok(s.planDiscovery.issues.includes('unsafe-directory'));
  assert.notEqual(f.run(resumePlan(canonicalPlan)).status, 0);
});

test('host-named package preflight accepts one forwarded separator after its default flags', async (t) => {
  const f = fixture(t);
  const manifest = JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8'));
  // The alias calls the dispatcher by name; the dispatcher table holds the default flags.
  assert.equal(manifest.scripts['codex:preflight'], 'node scripts/htyc.mjs codex:preflight');
  const { SUBCOMMANDS } = await import('../../../htyc.mjs');
  const defaults = SUBCOMMANDS['codex:preflight'].args;
  assert.deepEqual(defaults, ['--json']);
  assert.equal(f.summary([...defaults, '--', '--fresh']).mode, 'fresh');
  f.put(canonicalPlan, canonicalBody());
  const resumed = f.summary([...defaults, '--', '--resume', '--plan', canonicalPlan]);
  assert.equal(resumed.mode, 'resume');
  assert.equal(resumed.resume.plan.path, canonicalPlan);
  assert.notEqual(f.run([...defaults, '--', '--', '--fresh']).status, 0);
  assert.notEqual(f.run([...defaults, '--', '--unknown']).status, 0);
});

test('canonical resume exposes corpus warnings separately from selected identity readiness', (t) => {
  const f = fixture(t);
  f.put(canonicalPlan, canonicalBody() + '## Work\n' + 'x'.repeat(100000));
  f.put(
    '.plans/supporting/detail.md',
    '- Document Type: reference\n- Status: narrative\n## Detail\n' + 'x'.repeat(100000),
  );
  f.put('.plans/pending/old.md', '- Status: unfinished old proposal\n');
  let s = f.summary(resumePlan(canonicalPlan));
  assert.equal(s.planDiscovery.complete, false);
  assert.ok(s.planDiscovery.issues.includes('metadata-unknown'));
  assert.equal(s.planDiscovery.identityComplete, true);
  assert.deepEqual(s.planDiscovery.identityIssues, []);
  assert.equal(s.resume.planBinding.state, 'active');
  f.put('.plans/finished/duplicate.md', canonicalBody());
  s = f.summary(resumePlan(canonicalPlan));
  assert.equal(s.planDiscovery.identityComplete, false);
  assert.deepEqual(s.activePlans, []);
  assert.equal(s.resume.planBinding.state, 'ambiguous');
});

// Field shape only: keys of nested objects, `array` for arrays and typeof for the rest.
const shape = (value) =>
  Array.isArray(value)
    ? 'array'
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, shape(value[key])]),
        )
      : typeof value;

// Schema 2 keeps only these keys (sorted) in the fresh and resume JSON output.
const SCHEMA_KEYS = {
  output: [
    'activePlans',
    'canonicalVerification',
    'mode',
    'next',
    'planDiscovery',
    'readOnly',
    'repository',
    'resume',
    'schemaVersion',
    'sourcePriority',
  ],
  resume: ['diagnostics', 'plan', 'planBinding', 'warning'],
  diagnostics: ['limitations', 'planStatus', 'taskId', 'taskIdSource'],
};

test('fresh and resume JSON report schemaVersion 2 with only the kept top-level, resume and diagnostics keys', (t) => {
  const f = fixture(t);
  f.put(canonicalPlan, canonicalBody());
  const fresh = f.summary(['--fresh', '--json']);
  const resumed = f.summary(resumePlan(canonicalPlan));
  for (const s of [fresh, resumed])
    assert.deepEqual(
      { schemaVersion: s.schemaVersion, keys: Object.keys(shape(s)) },
      { schemaVersion: 2, keys: SCHEMA_KEYS.output },
    );
  assert.equal(fresh.resume, null);
  assert.deepEqual(
    {
      resume: Object.keys(shape(resumed.resume)),
      diagnostics: Object.keys(shape(resumed.resume.diagnostics)),
    },
    { resume: SCHEMA_KEYS.resume, diagnostics: SCHEMA_KEYS.diagnostics },
  );
});

// The selected plan's metadata decides the resume limitations: an identified plan with a known status adds none, a plan
// without a Plan ID adds plan-metadata-unknown, and a missing plan keeps an unknown status.
test('resume limitations follow the selected plan metadata', (t) => {
  const f = fixture(t);
  f.put(canonicalPlan, canonicalBody());
  f.put('.plans/no-id-plan.md', '# Plan\n- Status: active\n');
  const pick = (path) => {
    const d = f.summary(resumePlan(path)).resume.diagnostics;
    return {
      taskIdSource: d.taskIdSource,
      planStatus: d.planStatus,
      metadataUnknown: d.limitations.includes('plan-metadata-unknown'),
    };
  };
  assert.deepEqual(f.summary(resumePlan(canonicalPlan)).resume.diagnostics.limitations, []);
  assert.deepEqual(pick(canonicalPlan), {
    taskIdSource: 'plan-id',
    planStatus: 'active',
    metadataUnknown: false,
  });
  assert.deepEqual(pick('.plans/no-id-plan.md'), {
    taskIdSource: 'unknown',
    planStatus: 'active',
    metadataUnknown: true,
  });
  assert.deepEqual(pick('.plans/missing-plan.md'), {
    taskIdSource: 'unknown',
    planStatus: 'unknown',
    metadataUnknown: true,
  });
});
