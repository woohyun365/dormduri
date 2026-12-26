import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

// The htyc entry dispatcher (OSS-DIST 2.1, name confirmation PR): `node scripts/htyc.mjs <subcommand> [args...]` runs
// the module its table names with the fixed arguments, in the same process, as a direct `node <module> ...` run would.
const root = realpathSync(resolve(import.meta.dirname, '../../../..'));
const DISPATCHER = join(root, 'scripts/htyc.mjs');
const read = (path) => readFileSync(join(root, path), 'utf8');

// The package.json aliases keep their names, modules and fixed arguments.
const ALIASES = {
  'claude:workflow': ['scripts/agents/claude/workflow-entry.mjs'],
  'claude:preflight': ['scripts/agents/claude/session-preflight.mjs', '--json'],
  'claude:native': ['scripts/agents/claude/native-session.mjs'],
  'codex:workflow': ['scripts/agents/codex/workflow-entry.mjs'],
  'codex:completion': ['scripts/agents/codex/subagent-hook-records.mjs'],
  'codex:register': ['scripts/agents/codex/task-registry.mjs', 'register'],
  'codex:accept': ['scripts/agents/codex/task-registry.mjs', 'accept'],
  'codex:release': ['scripts/agents/codex/task-registry.mjs', 'release'],
  'codex:delegate': ['scripts/agents/codex/delegate-spec.mjs'],
  'codex:preflight': ['scripts/agents/codex/session-preflight.mjs', '--json'],
  'plan:impact': ['scripts/agents/common/plan-impact.mjs'],
};
// The modules the hooks, skills, agent definitions and workflow guides call directly: <host>:<module name>.
const MODULES = [
  'claude:native-session',
  'claude:review-ledger-source',
  'claude:review-packet-open',
  'codex:review-ledger-source',
  'codex:session-preflight',
  'common:citation-check',
  'common:discovery-questions',
  'common:dispatch-stability',
  'common:edit-sensors',
  'common:evidence-selector',
  'common:identifier-mask',
  'common:mutation-harness',
  'common:plan-reference-check',
  'common:plan-shape-check',
  'common:prototype-probe',
  'common:quote-check',
  'common:red-reason-check',
  'common:review-adjudication',
  'common:review-context-inputs',
  'common:review-prejudgment-phrases',
  'common:review-runner',
  'common:review-stop-analysis',
  'common:review-watch',
  'common:runner-log-check',
  'common:runner-read-trace',
  'common:workflow-entry',
];
const TABLE = {
  ...ALIASES,
  ...Object.fromEntries(
    MODULES.map((name) => {
      const [host, module] = name.split(':');
      return [name, [`scripts/agents/${host}/${module}.mjs`]];
    }),
  ),
};

const spawnOptions = ({ cwd = root, input = '', env = process.env } = {}) => ({
  cwd,
  input,
  env,
  encoding: 'utf8',
  timeout: 60_000,
});
const outcome = ({ status, stdout, stderr }) => ({ status, stdout, stderr });
// Each helper runs one fixed executable. A shell command holds no path of this machine: it reads them from the
// environment, as the hooks and the skills do (CodeQL #21).
const node = (args, options) => outcome(spawnSync(process.execPath, args, spawnOptions(options)));
const shell = (command, options) =>
  outcome(spawnSync('/bin/sh', ['-c', command], spawnOptions(options)));
function temporary(t, prefix) {
  const path = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

test('every spawn here names a fixed executable (R8b-5, CodeQL #21)', () => {
  const source = readFileSync(import.meta.filename, 'utf8');
  const executables = [...source.matchAll(/\bspawnSync\(([^,\s]+),/gu)].map(([, name]) => name);
  assert.ok(executables.length >= 4, 'R8b-5: the spawn calls are read');
  for (const name of executables)
    assert.match(name, /^(?:process\.execPath|'[a-z/]+')$/u, `R8b-5: spawn of ${name}`);
});

test('the subcommand table holds the aliases and the directly called modules (13 R1)', async () => {
  const { SUBCOMMANDS } = await import(pathToFileURL(DISPATCHER).href);
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(SUBCOMMANDS).map(([name, { module, args }]) => [name, [module, ...args]]),
    ),
    TABLE,
  );
});

test('every subcommand runs its module as a direct run does, for an argument error (13 R1)', () => {
  for (const [name, [module, ...fixed]] of Object.entries(TABLE)) {
    const direct = node([join(root, module), ...fixed, '--zz-r1']);
    assert.notEqual(direct.stderr, '', `${name}: the R1 input must produce a module message`);
    assert.deepEqual(node([DISPATCHER, name, '--zz-r1']), direct, `R1 ${name}`);
  }
});

test('a missing or unknown subcommand writes the usage to stderr and exits 1, not 2 (13 R2)', () => {
  for (const args of [[], ['nope'], ['constructor'], ['__proto__'], ['--help'], ['claude']]) {
    const result = node([DISPATCHER, ...args]);
    assert.equal(result.stdout, '', `R2 stdout ${JSON.stringify(args)}`);
    assert.match(
      result.stderr,
      /^usage: node scripts\/htyc\.mjs <subcommand> \[args\.\.\.\]$/mu,
      `R2 usage ${JSON.stringify(args)}`,
    );
    assert.equal(result.status, 1, `R2 exit ${JSON.stringify(args)}`);
  }
  assert.match(node([DISPATCHER, 'nope']).stderr, /^htyc: unknown subcommand: nope$/mu);
  assert.match(node([DISPATCHER]).stderr, /^ {2}claude:native$/mu);
});

// Writes the argv the module sees when the process exits: after the dispatcher has set it.
function capturedArgv(t, args) {
  const dir = temporary(t, 'htyc-argv-');
  const out = join(dir, 'argv.json');
  const preload = join(dir, 'capture.mjs');
  writeFileSync(
    preload,
    `import { writeFileSync } from 'node:fs';\n` +
      `process.on('exit', () => writeFileSync(${JSON.stringify(out)}, JSON.stringify(process.argv.slice(1))));\n`,
  );
  node(['--import', pathToFileURL(preload).href, ...args]);
  return JSON.parse(readFileSync(out, 'utf8'));
}

test('the package aliases call the dispatcher by name and pass the module the same argv (13 R3)', (t) => {
  const { scripts } = JSON.parse(read('package.json'));
  const aliases = Object.keys(scripts).filter((name) => /^(claude|codex|plan|htyc):/u.test(name));
  assert.deepEqual(aliases.sort(), Object.keys(ALIASES).sort());
  for (const name of aliases)
    assert.equal(scripts[name], `node scripts/htyc.mjs ${name}`, `R3 alias ${name}`);
  // pnpm passes `pnpm <alias> -- <args>` on with the leading `--`; the module gets it unchanged.
  for (const [name, [module, ...fixed]] of Object.entries(ALIASES)) {
    const given = ['--', '--zz-r3', 'a'];
    assert.deepEqual(
      capturedArgv(t, [DISPATCHER, name, ...given]),
      capturedArgv(t, [join(root, module), ...fixed, ...given]),
      `R3 argv ${name}`,
    );
  }
});

// R4: the Claude hook commands (project settings and the four read roles' frontmatter) run the hook module through
// the dispatcher and give the hook fixture the same output and exit as the module run directly.
const HOOK_COMMAND =
  /^node "\$CLAUDE_PROJECT_DIR\/scripts\/htyc\.mjs" claude:native-session (--hook(?: --[a-z-]+)?)$/u;
const SESSION = '11111111-2222-4333-8444-555555555555';
const HOOK_EVENTS = {
  '--hook': (project) => ({
    hook_event_name: 'SessionStart',
    session_id: SESSION,
    source: 'startup',
    cwd: project,
  }),
  '--hook --file-guard': (project) => ({
    hook_event_name: 'PreToolUse',
    session_id: SESSION,
    cwd: project,
    tool_name: 'Edit',
    tool_input: { file_path: join(project, 'a.txt'), old_string: 'x', new_string: 'y' },
  }),
  '--hook --sensor': (project) => ({
    hook_event_name: 'PostToolUse',
    session_id: SESSION,
    cwd: project,
    tool_name: 'Edit',
    tool_input: { file_path: join(project, 'a.txt'), old_string: 'x', new_string: 'y' },
    tool_response: { filePath: join(project, 'a.txt') },
  }),
  '--hook --review-read': (project) => ({
    hook_event_name: 'PreToolUse',
    session_id: SESSION,
    cwd: project,
    agent_id: 'agent-r4',
    agent_type: 'knu_researcher',
    tool_name: 'Grep',
    tool_input: { pattern: 'x' },
  }),
};
function hookRun(t, start, flags) {
  const project = temporary(t, 'htyc-hook-');
  spawnSync('git', ['init', '-q'], { cwd: project });
  writeFileSync(join(project, 'a.txt'), 'x\n');
  const result = start({
    cwd: project,
    env: { ...process.env, CLAUDE_PROJECT_DIR: project },
    input: JSON.stringify(HOOK_EVENTS[flags](project)),
  });
  return { ...result, stdout: result.stdout.replaceAll(project, '<project>') };
}

test('the hook commands reach the hook module through the dispatcher with the same judgment (13 R4)', (t) => {
  const settings = JSON.parse(read('.claude/settings.json'));
  const commands = new Set(
    Object.values(settings.hooks)
      .flat()
      .flatMap((entry) => entry.hooks.map((hook) => hook.command)),
  );
  // Each read role runs the read boundary hook; the set below alone would let one role drop its flag.
  for (const role of ['knu_reviewer', 'knu_explorer', 'knu_explorer_xhigh', 'knu_researcher']) {
    const command = /^ {10}command: '([^']+)'$/mu.exec(read(`.claude/agents/${role}.md`))?.[1];
    assert.equal(HOOK_COMMAND.exec(command ?? '')?.[1], '--hook --review-read', `R4 ${role} hook`);
    commands.add(command);
  }
  for (const command of commands) assert.match(command ?? '', HOOK_COMMAND, 'R4 hook command');
  assert.deepEqual(
    [...commands].map((command) => HOOK_COMMAND.exec(command)[1]).sort(),
    Object.keys(HOOK_EVENTS).sort(),
  );
  for (const command of commands) {
    const flags = HOOK_COMMAND.exec(command)[1];
    const viaCommand = hookRun(
      t,
      // The project is a fixture without the scripts, so the dispatcher comes from this repository.
      (options) =>
        shell(command.replaceAll('$CLAUDE_PROJECT_DIR/scripts/', '$HTYC_ROOT/scripts/'), {
          ...options,
          env: { ...options.env, HTYC_ROOT: root },
        }),
      flags,
    );
    const direct = hookRun(
      t,
      (options) =>
        node(
          [join(root, 'scripts/agents/claude/native-session.mjs'), ...flags.split(' ')],
          options,
        ),
      flags,
    );
    assert.deepEqual(viaCommand, direct, `R4 ${command}`);
  }
});

test('the Codex hook runs the edit sensors through the dispatcher inside codex sandbox (13 R4)', () => {
  const source = read('.codex/hooks/knu-subagent-hooks.mjs');
  assert.match(
    source,
    /'--',\n {6}'node',\n {6}`\$\{root\}\/scripts\/htyc\.mjs`,\n {6}'common:edit-sensors',\n {6}'codex',\n/u,
    'R4 Codex sensor call',
  );
  assert.doesNotMatch(source, /`\$\{root\}\/scripts\/agents\//u);
});

// R8: the skills anchor the helper's cwd at the repository root, as `pnpm -C <root>` (Claude) and `pnpm` choosing the
// root package from a directory without a package.json (Codex) did. The fixture is a git repository with a copy of the
// scripts, a plan in the local plan directory and a docs/ directory; the session cwd is docs/.
const CLAUDE_CALL =
  /\(cd "\$\{CLAUDE_PROJECT_DIR\}" && node scripts\/htyc\.mjs (claude:native) ([a-z-]+)\b[^`\n]*\)/gu;
const CODEX_CALL =
  /\(cd "\$\(git rev-parse --show-toplevel\)" && node scripts\/htyc\.mjs (codex:[a-z]+)(?: -- ([a-z-]+))?\b[^`\n]*\)/gu;
const ID = '00000000-0000-4000-8000-000000000000';
const PLANS = '.plans';
const PLAN = `${PLANS}/r8-plan.md`;
// Inputs without side effects whose output depends on the root the module takes: a relative path it resolves.
const R8 = {
  'claude:native prepare': ['prepare', '--spec', 'r8-missing.json'],
  'claude:native review': ['review', '--parent-subject', 'r8-missing.json', '--session', ID],
  'claude:native review-run': ['review-run', '--parent-subject', 'r8-missing.json', '--out', 'r8'],
  'claude:native settle': ['settle', '--task', ID, '--judgment', 'r8-missing.json'],
  'claude:native release': ['release', '--task', ID, '--ended'],
  'codex:delegate lanes': ['--', 'lanes', '--spec', 'package.json', '--out', '../r8.json'],
  'codex:delegate review-run': [
    '--',
    'review-run',
    '--lanes',
    'a',
    '--token',
    'abcd',
    '--round',
    '1',
    '--paths',
    'package.json',
    '--out',
    '../r8',
  ],
  'codex:register': ['--', '--dispatch', 'package.json', '--session', ID],
  'codex:workflow': ['--', '--request', 'x', '--mode', 'resume', '--plan', PLAN, '--json'],
};
// These take the root from their own file location and no relative path (Owner 2026-12-03 1.1): the same output
// from any cwd is their evidence, and the positive control does not apply.
const R8_CWD_INDEPENDENT = {
  'codex:completion': [
    '--',
    '--lane',
    'l',
    '--token',
    'abcd',
    '--role',
    'knu_explorer',
    '--model',
    'm',
    '--session',
    ID,
  ],
  'codex:accept': ['--', '--task', 'r8', '--role', 'knu_explorer', '--model', 'm', '--session', ID],
  'codex:release': ['--', '--task', 'r8', '--ended', '--session', ID],
  'codex:preflight': ['--', '--resume', '--plan', PLAN],
};
function r8Repository(t) {
  const repo = temporary(t, 'htyc-r8-');
  cpSync(join(root, 'scripts'), join(repo, 'scripts'), {
    recursive: true,
    filter: (source) => {
      const path = source
        .slice(root.length + 1)
        .split(sep)
        .join('/');
      if (path.endsWith('.test.mjs')) return false;
      return !path.startsWith('scripts/ci/') || path.startsWith('scripts/ci/lifecycle');
    },
  });
  cpSync(join(root, 'package.json'), join(repo, 'package.json'));
  mkdirSync(join(repo, PLANS));
  writeFileSync(join(repo, PLAN), '# R8\n\n- Plan ID: r8-plan\n- Status: proposed — 2026-12-03\n');
  mkdirSync(join(repo, 'docs'));
  spawnSync('git', ['init', '-q'], { cwd: repo });
  return repo;
}
const quote = (arg) => `'${arg.replaceAll("'", "'\\''")}'`;

test('the skills run the helpers with the cwd at the repository root, as the pnpm calls did (13 R8)', (t) => {
  const claude = ['knu-delegate', 'knu-review', 'knu-settle']
    .map((name) => read(`.claude/skills/${name}/SKILL.md`))
    .join('\n');
  const codex = ['knu-delegate', 'knu-review', 'knu-settle', 'knu-workflow']
    .map((name) => read(`.agents/skills/${name}/SKILL.md`))
    .join('\n');
  // No skill keeps a pnpm alias or a direct module call for these helpers.
  assert.doesNotMatch(
    `${claude}\n${codex}`,
    /pnpm[^`\n]*(?:claude|codex|plan):[a-z]/u,
    'R8 pnpm call',
  );
  // Every helper call anchors the cwd; the call set below alone would let one of two same calls drop it.
  assert.equal(
    [...`${claude}\n${codex}`.matchAll(/scripts\/htyc\.mjs"? (?:claude:native|codex:[a-z]+)\b/gu)]
      .length,
    [...claude.matchAll(CLAUDE_CALL)].length + [...codex.matchAll(CODEX_CALL)].length,
    'R8 every helper call anchors the cwd',
  );
  const calls = new Set([
    ...[...claude.matchAll(CLAUDE_CALL)].map(([, name, action]) => `${name} ${action}`),
    ...[...codex.matchAll(CODEX_CALL)].map(([, name, action]) =>
      name === 'codex:delegate' ? `${name} ${action}` : name,
    ),
  ]);
  assert.deepEqual(
    [...calls].sort(),
    [...Object.keys(R8), ...Object.keys(R8_CWD_INDEPENDENT)].sort(),
    'R8 skill calls',
  );
  const repo = r8Repository(t);
  const docs = join(repo, 'docs');
  const env = {
    ...process.env,
    CLAUDE_PROJECT_DIR: repo,
    PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH}`,
  };
  const prefix = (name) =>
    name.startsWith('claude:')
      ? '(cd "${CLAUDE_PROJECT_DIR}" && node scripts/htyc.mjs '
      : '(cd "$(git rev-parse --show-toplevel)" && node scripts/htyc.mjs ';
  const cases = [
    ...Object.entries(R8).map(([call, args]) => [call, args, true]),
    ...Object.entries(R8_CWD_INDEPENDENT).map(([call, args]) => [call, args, false]),
  ];
  for (const [call, args, dependsOnRoot] of cases) {
    const name = call.split(' ')[0];
    const [module, ...fixed] = TABLE[name];
    // Before: pnpm ran the alias's module with the cwd at the root.
    const before = node([join(repo, module), ...fixed, ...args], { cwd: repo, env });
    const skill = `${prefix(name)}${name} ${args.map(quote).join(' ')})`;
    const after = shell(skill, { cwd: docs, env });
    assert.deepEqual(after, before, `R8 ${call}`);
    // Positive control: the dispatcher run from the session cwd resolves against docs/.
    const fromDocs = node([join(repo, 'scripts/htyc.mjs'), name, ...args], { cwd: docs, env });
    if (dependsOnRoot) assert.notDeepEqual(fromDocs, before, `R8 control ${call}`);
    else assert.deepEqual(fromDocs, before, `R8 cwd-independent ${call}`);
  }
});
