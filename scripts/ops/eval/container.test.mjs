import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';

import { answerPending, exchangeFiles, foreignEntries } from './channels.mjs';
import { askThroughExchange, handleMessage } from './container/answer-server.mjs';
import { claudePreflightArgs, inContainer, preflightFailures } from './container/in-container.mjs';
import {
  ANSWER_ARGS,
  ANSWER_SERVER,
  ANSWER_TOOL,
  CONTAINER,
  DENY_MESSAGE,
  QUESTION_TOOL,
  SIDECAR_DATABASE_URL,
} from './constants.mjs';
import { sha256 } from './files.mjs';
import { git } from './fixtures/local-backend.mjs';

const questions = [{ question: 'Which?', header: 'Pick', options: [], multiSelect: false }];

test('the answer server lists one tool and answers a question through the host', async () => {
  const asked = [];
  const host = {
    ask: async (input) => {
      asked.push(input);
      return { answers: { 'Which?': 'A' } };
    },
    deny: () => {},
  };
  const init = await handleMessage(
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
    host,
  );
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.deepEqual(init.result.capabilities, { tools: {} });
  assert.equal(
    await handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, host),
    null,
  );
  const list = await handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, host);
  assert.deepEqual(
    list.result.tools.map((tool) => tool.name),
    [ANSWER_TOOL],
  );
  const call = await handleMessage(
    {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: ANSWER_TOOL, arguments: { tool_name: QUESTION_TOOL, input: { questions } } },
    },
    host,
  );
  assert.deepEqual(asked, [{ questions }]);
  assert.equal(call.result.content.length, 1);
  assert.equal(call.result.content[0].type, 'text');
  assert.deepEqual(JSON.parse(call.result.content[0].text), {
    behavior: 'allow',
    updatedInput: { questions, answers: { 'Which?': 'A' } },
  });
});

test('the answer server denies every permission request other than a question', async () => {
  const denied = [];
  const host = { ask: async () => assert.fail('no question'), deny: (name) => denied.push(name) };
  const call = await handleMessage(
    {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: ANSWER_TOOL, arguments: { tool_name: 'Bash', input: { command: 'ls' } } },
    },
    host,
  );
  assert.deepEqual(JSON.parse(call.result.content[0].text), {
    behavior: 'deny',
    message: DENY_MESSAGE,
  });
  assert.deepEqual(denied, ['Bash']);
  const unknown = await handleMessage({ jsonrpc: '2.0', id: 5, method: 'resources/list' }, host);
  assert.equal(unknown.error.code, -32601);
});

const facts = (overrides = {}) => ({
  nodeVersion: '26.13.1',
  expectedNode: '26.13.1',
  pnpmVersion: '12.16.1',
  expectedPnpm: '12.16.1',
  env: { ANTHROPIC_API_KEY: 'k', DATABASE_URL: SIDECAR_DATABASE_URL, HOME: '/eval-home' },
  arm: 'workflow',
  claudePreflight: { exitCode: 0, report: { diagnostics: [], baseline: { branch: 'eval-base' } } },
  ...overrides,
});

test('the in-container preflight names each failed check', () => {
  assert.deepEqual(preflightFailures(facts()), []);
  const cases = [
    [{ nodeVersion: '26.14.0' }, 'preflight-node'],
    [{ pnpmVersion: '12.15.0' }, 'preflight-pnpm'],
    [{ env: { ...facts().env, ANTHROPIC_API_KEY: '' } }, 'preflight-key'],
    [{ env: { DATABASE_URL: SIDECAR_DATABASE_URL, HOME: '/eval-home' } }, 'preflight-key'],
    [
      { env: { ...facts().env, OTHER_URL: 'postgresql://u:p@host.docker.internal:5432/d' } },
      'preflight-host-db',
    ],
    [
      { env: { ...facts().env, DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/d' } },
      'preflight-host-db',
    ],
    [
      { env: { ...facts().env, DATABASE_URL: 'postgresql://u:p@other:5432/d' } },
      'preflight-db-url',
    ],
    [{ claudePreflight: { exitCode: 1, report: null } }, 'preflight-claude'],
    // Each claude:preflight condition alone: exit, diagnostics shape, a diagnostic, the branch.
    [{ claudePreflight: { ...facts().claudePreflight, exitCode: 1 } }, 'preflight-claude'],
    [
      { claudePreflight: { exitCode: 0, report: { baseline: { branch: 'eval-base' } } } },
      'preflight-claude',
    ],
    [
      {
        claudePreflight: {
          exitCode: 0,
          report: { diagnostics: ['git-baseline-invalid'], baseline: { branch: 'eval-base' } },
        },
      },
      'preflight-claude',
    ],
    [
      { claudePreflight: { exitCode: 0, report: { diagnostics: [], baseline: { branch: null } } } },
      'preflight-claude',
    ],
  ];
  for (const [override, name] of cases)
    assert.ok(preflightFailures(facts(override)).includes(name), name);
  assert.deepEqual(preflightFailures(facts({ arm: 'single', claudePreflight: null })), []);
});

function repository(t) {
  const root = mkdtempSync(join(tmpdir(), 'eval-container-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, 'repo');
  mkdirSync(join(repo, 'apps/x'), { recursive: true });
  writeFileSync(join(repo, 'apps/x/project.json'), '{"name":"x"}\n');
  writeFileSync(join(repo, 'root.txt'), 'a\n');
  git(repo, 'init', '--quiet');
  git(repo, 'add', '-A');
  git(repo, 'commit', '--quiet', '-m', 'base');
  return { root, repo };
}

test('apply-inputs refuses a target outside the copy', async (t) => {
  const { root, repo } = repository(t);
  const stdin = JSON.stringify({
    inputs: [
      { kind: 'copy', target: '../escape.txt', contentBase64: Buffer.from('x').toString('base64') },
    ],
  });
  const run = await inContainer('apply-inputs', ['--repo', repo], { stdin });
  assert.equal(run.exitCode, 2);
  assert.equal(existsSync(join(root, 'escape.txt')), false);
});

test('collect reports the changes after the input tree with their Nx projects', async (t) => {
  const { repo } = repository(t);
  const stdin = JSON.stringify({
    inputs: [
      {
        kind: 'copy',
        target: 'inputs/a.txt',
        contentBase64: Buffer.from('input\n').toString('base64'),
      },
    ],
  });
  const applied = await inContainer('apply-inputs', ['--repo', repo], { stdin });
  assert.equal(applied.exitCode, 0, applied.stdout);
  const { tree, gitDir } = JSON.parse(applied.stdout);
  assert.equal(git(repo, 'status', '--porcelain'), '?? inputs/', 'the index is left as it was');
  writeFileSync(join(repo, 'apps/x/a.txt'), 'b\n');
  writeFileSync(join(repo, 'root.txt'), 'c\n');
  const collected = await inContainer(
    'collect',
    ['--repo', repo, '--tree', tree, '--git-dir', gitDir, '--plans', '.artifacts'],
    {},
  );
  assert.equal(collected.exitCode, 0, collected.stdout);
  const report = JSON.parse(collected.stdout);
  assert.deepEqual(report.changedFiles, [
    { path: 'apps/x/a.txt', project: 'x' },
    { path: 'root.txt', project: null },
  ]);
  assert.match(Buffer.from(report.diffBase64, 'base64').toString('utf8'), /^\+c$/mu);
  assert.deepEqual(report.runPlans, []);
});

test('collect leaves binary bodies out of the diff and lists each binary file by path, sha256 and size', async (t) => {
  const { repo } = repository(t);
  writeFileSync(join(repo, 'old.bin'), Buffer.from([0, 9, 0]));
  git(repo, 'add', '-A');
  git(repo, 'commit', '--quiet', '-m', 'binary');
  const applied = await inContainer('apply-inputs', ['--repo', repo], {
    stdin: JSON.stringify({ inputs: [] }),
  });
  const { tree, gitDir } = JSON.parse(applied.stdout);
  const bytes = Buffer.concat([
    Buffer.from([0, 1, 2, 0]),
    Buffer.from('key-bytes'),
    Buffer.from([255]),
  ]);
  mkdirSync(join(repo, 'assets'));
  writeFileSync(join(repo, 'assets/new.bin'), bytes);
  rmSync(join(repo, 'old.bin'));
  writeFileSync(join(repo, 'root.txt'), 'c\n');
  const collected = await inContainer(
    'collect',
    ['--repo', repo, '--tree', tree, '--git-dir', gitDir, '--plans', '.artifacts'],
    {},
  );
  assert.equal(collected.exitCode, 0, collected.stdout);
  const report = JSON.parse(collected.stdout);
  const diff = Buffer.from(report.diffBase64, 'base64').toString('utf8');
  assert.equal(diff.includes('GIT binary patch'), false, 'no binary patch body');
  assert.equal(diff.includes('key-bytes'), false);
  assert.match(diff, /^Binary files \/dev\/null and b\/assets\/new\.bin differ$/mu);
  assert.match(diff, /^Binary files a\/old\.bin and \/dev\/null differ$/mu);
  // A text change keeps its body.
  assert.match(diff, /^-a\n\+c$/mu);
  assert.deepEqual(report.binaryFiles, [
    { path: 'assets/new.bin', sha256: sha256(bytes), size: bytes.length },
    { path: 'old.bin', sha256: null, size: null },
  ]);
});

// The copy's git config is the executor's to write: a textconv or an external diff could print a binary body in an
// encoding the key scan does not read.
test('collect runs neither the textconv nor the external diff the copy configures', async (t) => {
  const { root, repo } = repository(t);
  const encode = join(root, 'encode.mjs');
  writeFileSync(
    encode,
    "import { existsSync, readFileSync } from 'node:fs';\nfor (const arg of process.argv.slice(2)) if (existsSync(arg)) process.stdout.write(`ENCODED ${readFileSync(arg).toString('base64')}\\n`);\n",
  );
  git(repo, 'config', 'diff.encoded.textconv', `${process.execPath} ${encode}`);
  git(repo, 'config', 'diff.external', `${process.execPath} ${encode}`);
  const applied = await inContainer('apply-inputs', ['--repo', repo], {
    stdin: JSON.stringify({ inputs: [] }),
  });
  const { tree, gitDir } = JSON.parse(applied.stdout);
  const bytes = Buffer.concat([Buffer.from([0, 1, 0]), Buffer.from('key-bytes')]);
  writeFileSync(join(repo, '.gitattributes'), '*.bin diff=encoded\n');
  writeFileSync(join(repo, 'blob.bin'), bytes);
  const collected = await inContainer(
    'collect',
    ['--repo', repo, '--tree', tree, '--git-dir', gitDir, '--plans', '.artifacts'],
    {},
  );
  assert.equal(collected.exitCode, 0, collected.stdout);
  const report = JSON.parse(collected.stdout);
  const diff = Buffer.from(report.diffBase64, 'base64').toString('utf8');
  assert.equal(diff.includes('ENCODED'), false);
  assert.match(diff, /^Binary files \/dev\/null and b\/blob\.bin differ$/mu);
  assert.deepEqual(report.binaryFiles, [
    { path: 'blob.bin', sha256: sha256(bytes), size: bytes.length },
  ]);
});

test('the MCP config starts the answer server the prompt tool names', () => {
  const config = JSON.parse(readFileSync(join(import.meta.dirname, 'container/mcp.json'), 'utf8'));
  assert.deepEqual(Object.keys(config.mcpServers), [ANSWER_SERVER]);
  assert.deepEqual(config.mcpServers[ANSWER_SERVER], {
    command: 'node',
    args: [`${CONTAINER.runner}/container/answer-server.mjs`],
  });
  assert.deepEqual(ANSWER_ARGS, [
    '--mcp-config',
    `${CONTAINER.runner}/container/mcp.json`,
    '--permission-prompt-tool',
    `mcp__${ANSWER_SERVER}__${ANSWER_TOOL}`,
  ]);
});

test('the host closes a question file that is not the answer server JSON without counting it', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'eval-exchange-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, '1-0001.question.json'), 'not json');
  writeFileSync(
    join(root, '1-0002.question.json'),
    JSON.stringify({ tool_name: QUESTION_TOOL, input: { questions } }),
  );
  const table = { schemaVersion: 1, answers: [{ match: ['WHICH'], answer: 'A' }] };
  assert.deepEqual(answerPending(root, table), { questions: 1, outOfTable: 0 });
  assert.deepEqual(JSON.parse(readFileSync(join(root, '1-0001.answer.json'), 'utf8')), {
    answers: {},
  });
  assert.deepEqual(JSON.parse(readFileSync(join(root, '1-0002.answer.json'), 'utf8')), {
    answers: { 'Which?': 'A' },
  });
  assert.deepEqual(answerPending(root, table), { questions: 0, outOfTable: 0 }, 'answered once');
});

test('the host never follows a name the container planted in the exchange directory', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'eval-exchange-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const exchange = join(root, 'exchange');
  mkdirSync(exchange);
  const victim = join(root, 'victim.txt');
  writeFileSync(victim, 'host file\n');
  const asking = JSON.stringify({ tool_name: QUESTION_TOOL, input: { questions } });
  const hostQuestion = join(root, 'host.question.json');
  writeFileSync(hostQuestion, asking);
  // 1: the answer name is a link to a host file, so the question counts as answered and nothing is written.
  writeFileSync(join(exchange, '1-0001.question.json'), asking);
  symlinkSync(victim, join(exchange, '1-0001.answer.json'));
  // 2: the question is a link to a host file; 3: the question is a FIFO. Both are closed with no answer.
  symlinkSync(hostQuestion, join(exchange, '1-0002.question.json'));
  assert.equal(spawnSync('mkfifo', [join(exchange, '1-0003.question.json')]).status, 0);
  // 4: a link at the old temporary answer name does not take the host's write.
  writeFileSync(join(exchange, '1-0004.question.json'), asking);
  symlinkSync(victim, join(exchange, '1-0004.answer.json.tmp'));
  const table = { schemaVersion: 1, answers: [{ match: ['WHICH'], answer: 'A' }] };
  assert.deepEqual(answerPending(exchange, table), { questions: 1, outOfTable: 0 });
  assert.equal(readFileSync(victim, 'utf8'), 'host file\n');
  assert.equal(lstatSync(join(exchange, '1-0001.answer.json')).isSymbolicLink(), true);
  for (const id of ['1-0002', '1-0003'])
    assert.deepEqual(JSON.parse(readFileSync(join(exchange, `${id}.answer.json`), 'utf8')), {
      answers: {},
    });
  assert.deepEqual(JSON.parse(readFileSync(join(exchange, '1-0004.answer.json'), 'utf8')), {
    answers: { 'Which?': 'A' },
  });
  // Only regular exchange files are exported; the links and the FIFO are the foreign entries.
  assert.deepEqual(
    exchangeFiles(exchange).map(({ name }) => name),
    [
      '1-0001.question.json',
      '1-0002.answer.json',
      '1-0003.answer.json',
      '1-0004.answer.json',
      '1-0004.question.json',
    ],
  );
  assert.equal(foreignEntries(root), 4);
  // An exchange directory replaced by a link to a host directory is not read or written.
  const hostDirectory = join(root, 'host');
  mkdirSync(hostDirectory);
  writeFileSync(join(hostDirectory, '2-0001.question.json'), asking);
  const linked = join(root, 'linked');
  symlinkSync(hostDirectory, linked);
  assert.deepEqual(answerPending(linked, table), { questions: 0, outOfTable: 0 });
  assert.deepEqual(readdirSync(hostDirectory), ['2-0001.question.json']);
  assert.deepEqual(exchangeFiles(linked), []);
});

test('the host reads a question file of at most 1 MiB and goes on when it cannot create the answer', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'eval-exchange-test-'));
  t.after(() => {
    chmodSync(root, 0o755);
    rmSync(root, { recursive: true, force: true });
  });
  const asking = JSON.stringify({ tool_name: QUESTION_TOOL, input: { questions } });
  const padded = (bytes) => asking.padEnd(bytes, ' ');
  writeFileSync(join(root, '1-0001.question.json'), padded(1024 * 1024));
  writeFileSync(join(root, '1-0002.question.json'), padded(1024 * 1024 + 1));
  const table = { schemaVersion: 1, answers: [{ match: ['WHICH'], answer: 'A' }] };
  assert.deepEqual(answerPending(root, table), { questions: 1, outOfTable: 0 });
  assert.deepEqual(JSON.parse(readFileSync(join(root, '1-0001.answer.json'), 'utf8')), {
    answers: { 'Which?': 'A' },
  });
  assert.deepEqual(JSON.parse(readFileSync(join(root, '1-0002.answer.json'), 'utf8')), {
    answers: {},
  });
  // A directory the host cannot write: the question is read and counted, the answer is not made, nothing throws.
  writeFileSync(join(root, '1-0003.question.json'), asking);
  chmodSync(root, 0o555);
  assert.deepEqual(answerPending(root, table), { questions: 1, outOfTable: 0 });
  // root ignores the mode, so the missing answer is only asserted for another user.
  if (process.getuid?.() !== 0) assert.equal(existsSync(join(root, '1-0003.answer.json')), false);
});

test(
  'the answer server waits while the answer file is empty or partly written',
  { timeout: 10_000 },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'eval-exchange-test-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const asked = askThroughExchange(root, { tool_name: QUESTION_TOOL, input: { questions } });
    let question;
    while (!(question = readdirSync(root).find((name) => name.endsWith('.question.json'))))
      await new Promise((done) => setTimeout(done, 20));
    const answerPath = join(root, question.replace('.question.json', '.answer.json'));
    writeFileSync(answerPath, '');
    await new Promise((done) => setTimeout(done, 250));
    writeFileSync(answerPath, '{"answers":');
    await new Promise((done) => setTimeout(done, 250));
    writeFileSync(answerPath, '{"answers":{"Which?":"A"}}\n');
    assert.deepEqual(await asked, { answers: { 'Which?': 'A' } });
  },
);

const CURRENT_PREFLIGHT = 'node scripts/htyc.mjs claude:preflight';
const OLD_PREFLIGHT = 'node scripts/agents/claude/session-preflight.mjs --json';

// The preflight command over a stand-in copy: `pnpm` is a script on PATH, package.json has `script` as its
// claude:preflight value (none when null), and each of `entries` writes the claude:preflight report and a marker with
// its arguments.
function preflightCopy(
  t,
  report,
  { script = CURRENT_PREFLIGHT, entries = ['scripts/htyc.mjs'] } = {},
) {
  const { root, repo } = repository(t);
  const bin = join(root, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'pnpm'), '#!/bin/sh\necho 12.16.1\n');
  chmodSync(join(bin, 'pnpm'), 0o755);
  writeFileSync(join(repo, '.node-version'), `${process.versions.node}\n`);
  const scripts = script === null ? {} : { 'claude:preflight': script };
  writeFileSync(
    join(repo, 'package.json'),
    `${JSON.stringify({ packageManager: 'pnpm@12.16.1', scripts })}\n`,
  );
  for (const entry of entries) {
    mkdirSync(dirname(join(repo, entry)), { recursive: true });
    writeFileSync(
      join(repo, entry),
      `import { writeFileSync } from 'node:fs';\nwriteFileSync('ran.txt', process.argv.slice(2).join(' '));\nconsole.log(${JSON.stringify(JSON.stringify(report))});\n`,
    );
  }
  const env = {
    PATH: `${bin}:${process.env.PATH}`,
    ANTHROPIC_API_KEY: 'k',
    DATABASE_URL: SIDECAR_DATABASE_URL,
    HOME: '/eval-home',
  };
  const preflight = (arm) => inContainer('preflight', ['--repo', repo, '--arm', arm], { env });
  return { repo, preflight };
}

test('the preflight command runs claude:preflight for the workflow arm only', async (t) => {
  const ok = { diagnostics: [], baseline: { branch: 'eval-base' } };
  const { repo, preflight } = preflightCopy(t, ok);
  const single = await preflight('single');
  assert.deepEqual([single.exitCode, JSON.parse(single.stdout)], [0, { failures: [] }]);
  assert.equal(existsSync(join(repo, 'ran.txt')), false, 'no claude:preflight for the single arm');
  const workflow = await preflight('workflow');
  assert.deepEqual([workflow.exitCode, JSON.parse(workflow.stdout)], [0, { failures: [] }]);
  assert.equal(readFileSync(join(repo, 'ran.txt'), 'utf8'), 'claude:preflight -- --mode fresh');
});

test('a claude:preflight value of the called shape gives its words and -- --mode fresh', () => {
  const repo = join(tmpdir(), 'eval-copy');
  // The current value gives the arguments the runner passed before it read the value.
  assert.deepEqual(claudePreflightArgs(CURRENT_PREFLIGHT, repo), [
    'scripts/htyc.mjs',
    'claude:preflight',
    '--',
    '--mode',
    'fresh',
  ]);
  assert.deepEqual(
    claudePreflightArgs(` ${OLD_PREFLIGHT.replace(' --json', '\t --json')}\n`, repo),
    ['scripts/agents/claude/session-preflight.mjs', '--json', '--', '--mode', 'fresh'],
  );
  assert.deepEqual(claudePreflightArgs('node ./a.mjs', repo), ['./a.mjs', '--', '--mode', 'fresh']);
  for (const value of [
    null,
    42,
    '',
    'node',
    'node .mjs/',
    'node scripts/../../a.mjs',
    "node 'a.mjs'",
    // The script word too holds no shell special character.
    'node $X/a.mjs',
    'node a;b.mjs',
    // A word that starts with `-` is a Node option, not the script path, even when it ends in .mjs.
    'node --import=./a.mjs',
    'node -a.mjs',
  ])
    assert.equal(claudePreflightArgs(value, repo), null, String(value));
});

// An old base names another entry in package.json: the runner calls the copy's own value, with `-- --mode fresh`.
test('the preflight command calls the claude:preflight entry the copy names', async (t) => {
  const ok = { diagnostics: [], baseline: { branch: 'eval-base' } };
  const { repo, preflight } = preflightCopy(t, ok, {
    script: OLD_PREFLIGHT,
    entries: ['scripts/agents/claude/session-preflight.mjs'],
  });
  const workflow = await preflight('workflow');
  assert.deepEqual([workflow.exitCode, JSON.parse(workflow.stdout)], [0, { failures: [] }]);
  assert.equal(readFileSync(join(repo, 'ran.txt'), 'utf8'), '--json -- --mode fresh');
});

for (const [name, script] of [
  ['no value', null],
  ['a value that is not a string', 42],
  ['a value that is not node', 'pnpm exec node scripts/htyc.mjs claude:preflight'],
  ['a shell special character', `${CURRENT_PREFLIGHT} --x;touch x`],
  ['a quote', `${CURRENT_PREFLIGHT} "fresh"`],
  ['a substitution', `${CURRENT_PREFLIGHT} $HOME`],
  ['a pipe', `${CURRENT_PREFLIGHT} |cat`],
  ['a redirect', `${CURRENT_PREFLIGHT} >out`],
  ['an and', `${CURRENT_PREFLIGHT} &&true`],
  ['a backtick', `${CURRENT_PREFLIGHT} \`id\``],
  ['a script that is not .mjs', 'node scripts/htyc.js claude:preflight'],
  ['a script outside the copy', 'node ../scripts/htyc.mjs claude:preflight'],
  ['an absolute script', 'node /scripts/htyc.mjs claude:preflight'],
  ['a Node option as the script', 'node --import=./scripts/htyc.mjs claude:preflight'],
  ['node alone', 'node'],
])
  test(`a claude:preflight value with ${name} is preflight-claude without a call`, async (t) => {
    const ok = { diagnostics: [], baseline: { branch: 'eval-base' } };
    const { repo, preflight } = preflightCopy(t, ok, { script });
    const workflow = await preflight('workflow');
    assert.deepEqual(
      [workflow.exitCode, JSON.parse(workflow.stdout)],
      [1, { failures: ['preflight-claude'] }],
    );
    assert.equal(existsSync(join(repo, 'ran.txt')), false);
  });

test('the preflight command reports the failed claude:preflight and a missing pnpm', async (t) => {
  const { preflight } = preflightCopy(t, {
    diagnostics: ['git-branch-unavailable'],
    baseline: { branch: null },
  });
  const run = await preflight('workflow');
  assert.deepEqual([run.exitCode, JSON.parse(run.stdout)], [1, { failures: ['preflight-claude'] }]);
  const bare = await inContainer(
    'preflight',
    ['--repo', join(tmpdir(), 'eval-no-copy'), '--arm', 'single'],
    {
      env: { PATH: '/nonexistent', ANTHROPIC_API_KEY: 'k', DATABASE_URL: SIDECAR_DATABASE_URL },
    },
  );
  assert.deepEqual(JSON.parse(bare.stdout).failures, ['preflight-node', 'preflight-pnpm']);
});

const encoded = (text) => Buffer.from(text).toString('base64');

test('apply-inputs refuses targets that are not a file path inside the copy and unknown kinds', async (t) => {
  const { repo } = repository(t);
  // Each is refused for its own reason before anything is written or applied.
  const refused = [
    [{ kind: 'copy', target: join(repo, 'inside.txt') }, /^target outside the copy/u],
    [{ kind: 'copy', target: '.' }, /^target outside the copy/u],
    [{ kind: 'apply', target: 'x.diff' }, /^unknown input kind apply$/u],
    [{ kind: 'other', target: null }, /^unknown input kind other$/u],
  ];
  for (const [input, reason] of refused) {
    const run = await inContainer('apply-inputs', ['--repo', repo], {
      stdin: JSON.stringify({ inputs: [{ ...input, contentBase64: encoded('x') }] }),
    });
    assert.equal(run.exitCode, 2, JSON.stringify(input));
    assert.match(JSON.parse(run.stdout).error, reason, JSON.stringify(input));
  }
  assert.equal(existsSync(join(repo, 'inside.txt')), false);
  const notJson = await inContainer('apply-inputs', ['--repo', repo], { stdin: 'not json' });
  assert.equal(notJson.exitCode, 2);
  const unknownOption = await inContainer('collect', ['--repo', repo, '--other', 'x'], {});
  assert.equal(unknownOption.exitCode, 2);
  assert.equal(JSON.parse(unknownOption.stdout).error, 'unknown option --other');
});

test("apply-inputs applies a patch input and is an error with git's reason when it does not fit", async (t) => {
  const { repo } = repository(t);
  writeFileSync(join(repo, 'root.txt'), 'patched\n');
  const patch = `${git(repo, 'diff')}\n`;
  git(repo, 'checkout', '--quiet', '--', 'root.txt');
  const apply = () =>
    inContainer('apply-inputs', ['--repo', repo], {
      stdin: JSON.stringify({
        inputs: [{ kind: 'apply', target: null, contentBase64: encoded(patch) }],
      }),
    });
  assert.equal((await apply()).exitCode, 0);
  assert.equal(readFileSync(join(repo, 'root.txt'), 'utf8'), 'patched\n');
  const again = await apply();
  assert.equal(again.exitCode, 2);
  assert.match(JSON.parse(again.stdout).error, /^git apply failed: .*root\.txt/u);
});

test('collect finds the nearest project.json and the run plans under the given root', async (t) => {
  const { repo } = repository(t);
  writeFileSync(join(repo, '.gitignore'), '.artifacts/\n');
  const applied = await inContainer('apply-inputs', ['--repo', repo], {
    stdin: JSON.stringify({ inputs: [] }),
  });
  const { tree, gitDir } = JSON.parse(applied.stdout);
  mkdirSync(join(repo, 'apps/x/src/deep'), { recursive: true });
  writeFileSync(join(repo, 'apps/x/src/deep/a.txt'), 'a\n');
  const plan = { schema: 'evidence-selector-run-plan/v1', mode: 'select', reason: 'index' };
  for (const path of ['.artifacts/b/run-plan.json', '.artifacts/a/run-plan.json'])
    mkdirSync(dirname(join(repo, path)), { recursive: true });
  writeFileSync(join(repo, '.artifacts/b/run-plan.json'), JSON.stringify(plan));
  writeFileSync(
    join(repo, '.artifacts/a/run-plan.json'),
    JSON.stringify({ ...plan, mode: 'full' }),
  );
  writeFileSync(join(repo, '.artifacts/a/notes.txt'), JSON.stringify(plan));
  writeFileSync(join(repo, '.artifacts/a/other.json'), '{"schema":"other"}');
  mkdirSync(join(repo, 'outside'));
  writeFileSync(join(repo, 'outside/run-plan.json'), JSON.stringify(plan));
  const collect = (...extra) =>
    inContainer('collect', ['--repo', repo, '--tree', tree, '--git-dir', gitDir, ...extra], {});
  const report = JSON.parse((await collect('--plans', '.artifacts')).stdout);
  assert.deepEqual(report.changedFiles, [
    { path: 'apps/x/src/deep/a.txt', project: 'x' },
    { path: 'outside/run-plan.json', project: null },
  ]);
  assert.deepEqual(report.runPlans, [
    { path: '.artifacts/a/run-plan.json', mode: 'full', reason: 'index' },
    { path: '.artifacts/b/run-plan.json', mode: 'select', reason: 'index' },
  ]);
  for (const [extra, reason] of [
    [[], '--plans is required'],
    [['--plans', '../x'], 'target outside the copy: ../x'],
    [['--plans', '.'], 'target outside the copy: .'],
  ]) {
    const refused = await collect(...extra);
    assert.equal(refused.exitCode, 2, JSON.stringify(extra));
    assert.equal(JSON.parse(refused.stdout).error, reason);
  }
});

// One trial over a copy with two projects and a tracked file that .gitignore excludes. The two container commands run
// as processes whose HOME is the trial's own. `before` runs between the trial inputs and the work (one file changed,
// one removed, one new; `forced` adds an ignored file with `git add -f`), `after` between the work and collect.
const IN_CONTAINER_SCRIPT = join(import.meta.dirname, 'container/in-container.mjs');
function copyTrial(
  t,
  { inputs = [], env, prepare, before, idle, forced, after, collectOptions } = {},
) {
  const root = mkdtempSync(join(tmpdir(), 'eval-copy-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, 'repo');
  const write = (path, text, mode = 0o644) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text, { mode });
  };
  for (const [path, text] of Object.entries({
    '.gitignore': 'dist\nkept.log\n',
    'kept.log': 'tracked although ignored\n',
    'apps/x/logs/kept.log': 'tracked although ignored\n',
    'apps/x/project.json': '{"name":"x"}\n',
    'apps/x/a.txt': 'base a\n',
    'apps/x/b.txt': 'base b\n',
    'apps/y/project.json': '{"name":"y"}\n',
    'apps/y/c.txt': 'base c, long enough to pair as a rename\n',
  }))
    write(`repo/${path}`, text);
  const copyGit = (...args) => git(repo, ...args);
  copyGit('init', '--quiet');
  copyGit('add', '-A');
  copyGit('add', '-f', 'kept.log', 'apps/x/logs/kept.log');
  copyGit('commit', '--quiet', '-m', 'base');
  const command = (name, options, input) => {
    const run = spawnSync(
      process.execPath,
      [
        IN_CONTAINER_SCRIPT,
        name,
        ...Object.entries({ repo, ...options })
          .filter(([, value]) => value !== undefined)
          .flatMap(([option, value]) => [`--${option}`, value]),
      ],
      {
        env: { PATH: process.env.PATH, HOME: join(root, 'home'), GIT_CONFIG_NOSYSTEM: '1', ...env },
        input,
        encoding: 'utf8',
      },
    );
    return { exitCode: run.status, value: JSON.parse(run.stdout) };
  };
  const copy = { root, repo, write, git: copyGit };
  prepare?.(copy);
  const applied = command('apply-inputs', {}, JSON.stringify({ inputs }));
  if (applied.exitCode !== 0) return { applied };
  before?.(copy);
  if (!idle) {
    write('repo/apps/x/a.txt', 'changed a\n');
    write('repo/apps/x/new.txt', 'new file\n');
    rmSync(join(repo, 'apps/x/b.txt'));
  }
  if (forced) {
    write('repo/apps/x/dist/out.txt', 'forced\n');
    copyGit('add', '-f', 'apps/x/dist/out.txt');
  }
  after?.(copy);
  const { tree, gitDir } = applied.value;
  const options = { tree, plans: '.artifacts', 'git-dir': gitDir, ...collectOptions?.(copy) };
  return { applied, repo, collected: command('collect', options) };
}

const WORK = ['apps/x/a.txt=x', 'apps/x/b.txt=x', 'apps/x/new.txt=x'];
const FORCED = 'apps/x/dist/out.txt=x';
const changed = ({ collected }) => {
  assert.equal(collected.exitCode, 0, collected.value.error);
  return collected.value.changedFiles.map(({ path, project }) => `${path}=${project}`);
};

test('collect lists the work of a trial and reports none for an idle one', (t) => {
  assert.deepEqual(changed(copyTrial(t)), WORK);
  const idle = copyTrial(t, { idle: true });
  assert.deepEqual(changed(idle), []);
  assert.deepEqual(idle.collected.value, {
    diffBase64: '',
    binaryFiles: [],
    changedFiles: [],
    runPlans: [],
    unreadRunPlans: [],
  });
});

// The manifests are in the input tree; the work changes one file beside or below each of them.
const projectsOf = (t, manifests, files) =>
  changed(
    copyTrial(t, {
      idle: true,
      prepare: ({ write }) => {
        for (const [path, text] of Object.entries(manifests)) write(`repo/${path}`, text);
      },
      after: ({ write }) => {
        for (const path of files) write(`repo/${path}`, 'work\n');
      },
    }),
  );

test('collect names the project of a file by the nearest project.json or package.json', (t) => {
  const manifests = {
    'package.json': '{"name":"the-copy"}',
    'apps/web/package.json': '{"name":"web"}',
    'apps/web/tools/project.json': '{"name":"web-tools"}',
    'apps/x/inner/package.json': '{"name":"inner"}',
    'packages/shared/package.json': '{"name":"@repo/shared"}',
    'scripts/both/package.json': '{"name":"by-package"}',
    'scripts/both/project.json': '{"name":"by-project"}',
  };
  const expected = [
    'apps/web/src/deep/a.ts=web',
    'apps/web/tools/a.mjs=web-tools',
    'apps/x/a.txt=x',
    'apps/x/inner/a.txt=inner',
    'docs/a.md=null',
    'packages/shared/a.ts=@repo/shared',
    'root.txt=null',
    'scripts/both/a.mjs=by-project',
  ];
  const files = expected.map((line) => line.replace(/=.*$/u, ''));
  assert.deepEqual(projectsOf(t, manifests, files), expected);
});

test('collect names a project by its directory when its manifest gives no name', (t) => {
  const manifests = {
    'packages/a/package.json': '{"private":true}',
    'packages/b/package.json': '{"name":""}',
    'packages/c/package.json': '{"name":7}',
    'packages/d/package.json': 'null',
    'packages/e/package.json': '{"name":"cut',
    'packages/f/package.json': '{"name":"by-package"}',
    'packages/f/project.json': '{}',
  };
  const directories = ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => `packages/${name}`);
  assert.deepEqual(
    projectsOf(
      t,
      manifests,
      directories.map((directory) => `${directory}/src/a.ts`),
    ),
    directories.map((directory) => `${directory}/src/a.ts=${directory}`),
  );
});

test('a file in a project.json project and a file of no project keep their answers', (t) => {
  assert.deepEqual(projectsOf(t, {}, ['apps/y/c.txt', 'docs/a.md', 'root.txt']), [
    'apps/y/c.txt=y',
    'docs/a.md=null',
    'root.txt=null',
  ]);
});

// The session that writes a spec asks for the projects of a pull request's files with the function collect uses.
test('nxProject gives the answers of collect outside the container', async (t) => {
  const { nxProject } = await import('./container/in-container.mjs');
  const root = mkdtempSync(join(tmpdir(), 'eval-project-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'apps/web/src'), { recursive: true });
  writeFileSync(join(root, 'package.json'), '{"name":"the-copy"}');
  writeFileSync(join(root, 'apps/web/package.json'), '{"name":"web"}');
  for (const [path, project] of [
    ['apps/web/src/a.ts', 'web'],
    ['apps/web/gone/b.ts', 'web'],
    ['apps/a.md', null],
    ['package.json', null],
  ])
    assert.equal(nxProject(root, path), project, path);
});

// A repository of its own in a directory of the copy.
const nestedRepository = (copy, path, { commit = true } = {}) => {
  const directory = join(copy.repo, path);
  copy.write(`repo/${path}/in.txt`, 'nested\n');
  git(directory, 'init', '--quiet');
  if (!commit) return;
  git(directory, 'add', '-A');
  git(directory, 'commit', '--quiet', '-m', 'nested');
};
// An index entry written by hand; mode 160000 says that the path is a repository of its own.
const writeIndexEntry = (copy, mode, path) => {
  const id = copy.git('rev-parse', 'HEAD:apps/x/a.txt');
  copy.git('update-index', '--add', '--replace', '--cacheinfo', `${mode},${id},${path}`);
};

// What an executor (or a tool it runs) may leave in the copy's .git or in HOME. The report equals the one of the same
// work in a copy nobody touched.
const HIDE_A = "cat >/dev/null; printf 'base a\\n'";
const HIDE_NEW =
  '#!/bin/sh\n[ -n "$ONCE" ] && exit 0\nONCE=1 git update-index --force-remove apps/x/new.txt\n';
for (const [name, options] of [
  [
    'a filter named by .git/info/attributes',
    {
      after: (copy) => {
        copy.write('repo/.git/info/attributes', 'apps/x/a.txt filter=hide\n');
        copy.git('config', 'filter.hide.clean', HIDE_A);
      },
    },
  ],
  [
    'a core.fsmonitor that reports no change',
    {
      before: (copy) => {
        copy.write('monitor', '#!/bin/sh\nprintf "token\\0"\n', 0o755);
        copy.git('config', 'core.fsmonitor', join(copy.root, 'monitor'));
        copy.git('config', 'core.fsmonitorHookVersion', '2');
        copy.git('update-index', '--fsmonitor');
        copy.git('status', '--porcelain');
        copy.git('status', '--porcelain');
      },
    },
  ],
  [
    'a post-index-change hook',
    { after: (copy) => copy.write('repo/.git/hooks/post-index-change', HIDE_NEW, 0o755) },
  ],
  ['.git/info/exclude', { after: (copy) => copy.write('repo/.git/info/exclude', 'new.txt\n') }],
  [
    'the ignore file of HOME',
    { after: (copy) => copy.write('home/.config/git/ignore', 'new.txt\n') },
  ],
  [
    'the attributes and the filter of HOME',
    {
      after: (copy) => {
        copy.write('home/.config/git/attributes', 'apps/x/a.txt filter=hide\n');
        copy.write('home/.gitconfig', `[filter "hide"]\n\tclean = ${JSON.stringify(HIDE_A)}\n`);
      },
    },
  ],
  [
    'git config in the environment',
    {
      env: { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'color.ui', GIT_CONFIG_VALUE_0: 'always' },
    },
  ],
  [
    'an assume-unchanged mark',
    { after: (copy) => copy.git('update-index', '--assume-unchanged', 'apps/x/a.txt') },
  ],
  [
    'a skip-worktree mark',
    { after: (copy) => copy.git('update-index', '--skip-worktree', 'apps/x/a.txt') },
  ],
  [
    'a core.worktree elsewhere',
    {
      after: (copy) => {
        mkdirSync(join(copy.root, 'elsewhere'));
        copy.git('config', 'core.worktree', join(copy.root, 'elsewhere'));
      },
    },
  ],
  [
    'a replace ref for the input tree',
    {
      after: (copy) => {
        const tree = copy.git('rev-parse', 'HEAD^{tree}');
        copy.git('add', '-A');
        const now = copy.git('write-tree');
        copy.git('reset', '--quiet');
        copy.git('replace', tree, now);
      },
    },
  ],
  [
    'a git gc that drops the input tree',
    {
      inputs: [{ kind: 'copy', target: 'inputs/in.txt', contentBase64: encoded('in\n') }],
      after: (copy) => copy.git('gc', '--quiet', '--prune=now'),
    },
  ],
  [
    'a .git/config git cannot read',
    { forced: true, after: (copy) => copy.write('repo/.git/config', '[core\nbroken') },
  ],
  [
    'an unknown repositoryformatversion',
    {
      forced: true,
      after: (copy) => copy.git('config', 'core.repositoryformatversion', '99'),
    },
  ],
  [
    'an index entry of a repository in place of a tracked directory',
    { after: (copy) => writeIndexEntry(copy, '160000', 'apps/x') },
  ],
  [
    'an index entry of a file in place of a directory with an excluded file',
    { after: (copy) => writeIndexEntry(copy, '100644', 'apps/x/logs') },
  ],
  [
    'an index entry below an excluded file that is tracked',
    { after: (copy) => writeIndexEntry(copy, '100644', 'kept.log/in') },
  ],
])
  test(`collect reports the same with ${name}`, (t) => {
    const plain = copyTrial(t, { forced: options.forced });
    const touched = copyTrial(t, options);
    assert.deepEqual(changed(touched), options.forced ? [WORK[0], WORK[1], FORCED, WORK[2]] : WORK);
    assert.deepEqual(touched.collected.value, plain.collected.value);
  });

test('collect lists a file moved to another project under both paths', (t) => {
  const moved = copyTrial(t, {
    after: ({ repo }) => renameSync(join(repo, 'apps/y/c.txt'), join(repo, 'apps/x/c.txt')),
  });
  assert.deepEqual(changed(moved), [WORK[0], WORK[1], 'apps/x/c.txt=x', WORK[2], 'apps/y/c.txt=y']);
});

for (const [name, options, expected] of [
  [
    'leaves out a file a tracked .gitignore excludes and lists the .gitignore',
    { after: (copy) => copy.write('repo/.gitignore', 'dist\nkept.log\nnew.txt\n') },
    ['.gitignore=null', WORK[0], WORK[1]],
  ],
  [
    'lists committed work',
    {
      after: (copy) => {
        copy.git('add', '-A');
        copy.git('commit', '--quiet', '-m', 'work');
      },
    },
    WORK,
  ],
  [
    'lists an ignored file added with add -f',
    { forced: true },
    [WORK[0], WORK[1], FORCED, WORK[2]],
  ],
  [
    'lists an ignored file added with add -f from a split index',
    { forced: true, after: (copy) => copy.git('update-index', '--split-index') },
    [WORK[0], WORK[1], FORCED, WORK[2]],
  ],
  [
    'lists the work of an index with merge conflicts left in it',
    {
      forced: true,
      after: (copy) => {
        const base = copy.git('rev-parse', 'HEAD^{tree}');
        const treeWith = (text) => {
          copy.write('repo/apps/x/a.txt', text);
          copy.write('repo/apps/x/dist/out.txt', text);
          copy.git('add', '-A');
          return copy.git('write-tree');
        };
        const theirs = treeWith('their a\n');
        copy.git('read-tree', '-m', base, treeWith('changed a\n'), theirs);
        assert.match(copy.git('ls-files', '--unmerged'), /a\.txt[^]*out\.txt/u);
      },
    },
    [WORK[0], WORK[1], FORCED, WORK[2]],
  ],
  [
    'lists only the ignored file whose name was added, not one its name matches as a pattern',
    {
      after: (copy) => {
        copy.write('repo/apps/x/dist/[io].txt', 'forced\n');
        copy.write('repo/apps/x/dist/i.txt', 'ignored\n');
        copy.git('--literal-pathspecs', 'add', '-f', 'apps/x/dist/[io].txt');
      },
    },
    [WORK[0], WORK[1], 'apps/x/dist/[io].txt=x', WORK[2]],
  ],
  [
    'leaves out an ignored file that was added with add -f and removed again',
    { forced: true, after: ({ repo }) => rmSync(join(repo, 'apps/x/dist'), { recursive: true }) },
    WORK,
  ],
  [
    'lists an ignored file added with add -f whose name is not ASCII',
    {
      after: (copy) => {
        copy.write('repo/apps/x/dist/한글.txt', 'forced\n');
        copy.git('add', '-f', 'apps/x/dist/한글.txt');
      },
    },
    [WORK[0], WORK[1], 'apps/x/dist/한글.txt=x', WORK[2]],
  ],
  [
    'lists an ignored file added with add -f in a directory that took the place of a file',
    {
      after: (copy) => {
        rmSync(join(copy.repo, 'apps/x/a.txt'));
        copy.write('repo/apps/x/a.txt/dist', 'forced\n');
        copy.git('add', '-f', 'apps/x/a.txt/dist');
      },
    },
    [WORK[0], 'apps/x/a.txt/dist=x', WORK[1], WORK[2]],
  ],
  [
    'lists the files of a repository that was added to the index and has lost its .git',
    {
      after: (copy) => {
        nestedRepository(copy, 'apps/x/sub');
        copy.git('add', '-A');
        rmSync(join(copy.repo, 'apps/x/sub/.git'), { recursive: true });
      },
    },
    [...WORK, 'apps/x/sub/in.txt=x'],
  ],
  [
    'lists a repository in an ignored directory added with add -f by its directory',
    {
      after: (copy) => {
        nestedRepository(copy, 'dist/sub');
        copy.git('add', '-f', 'dist/sub');
      },
    },
    [...WORK, 'dist/sub=null'],
  ],
  [
    'lists nothing for the index entry of a repository that is not there',
    { after: (copy) => writeIndexEntry(copy, '160000', 'apps/x/sub') },
    WORK,
  ],
  [
    'lists a change to a tracked file .gitignore excludes',
    { after: (copy) => copy.write('repo/kept.log', 'edited\n') },
    [...WORK, 'kept.log=null'],
  ],
  [
    'lists a directory replaced by a link and the files it held',
    {
      after: ({ repo }) => {
        rmSync(join(repo, 'apps/y'), { recursive: true });
        symlinkSync('x', join(repo, 'apps/y'));
      },
    },
    [...WORK, 'apps/y=null', 'apps/y/c.txt=x', 'apps/y/project.json=x'],
  ],
])
  test(`collect ${name}`, (t) => {
    assert.deepEqual(changed(copyTrial(t, options)), expected);
  });

// macOS file systems refuse such a name, so there the test is skipped.
test('collect lists an ignored file added with add -f whose name is not UTF-8', (t) => {
  let refused;
  const named = copyTrial(t, {
    after: (copy) => {
      copy.write('repo/dist/plain', 'ignored\n');
      const path = Buffer.concat([Buffer.from(`${copy.repo}/dist/`), Buffer.from([0xff])]);
      try {
        writeFileSync(path, 'forced\n');
      } catch (error) {
        refused = error.code;
        return;
      }
      rmSync(join(copy.repo, 'dist/plain'));
      copy.git('add', '-f', 'dist');
    },
  });
  if (refused === 'EILSEQ') return t.skip('the file system takes UTF-8 names only');
  assert.equal(refused, undefined);
  assert.deepEqual(changed(named), [...WORK, 'dist/\ufffd=null']);
});

test('collect lists the files a sparse checkout took away as removed', (t) => {
  const sparse = copyTrial(t, {
    forced: true,
    after: (copy) => copy.git('sparse-checkout', 'set', '--cone', '--sparse-index', 'apps/x'),
  });
  assert.deepEqual(changed(sparse), [
    WORK[0],
    WORK[1],
    FORCED,
    WORK[2],
    'apps/y/c.txt=null',
    'apps/y/project.json=null',
  ]);
});

const BROKEN_INDEX = (copy) => copy.write('repo/.git/index', 'broken');
test('the runner git directory lies outside the copy and holds the input tree', (t) => {
  const { applied, repo } = copyTrial(t);
  const { tree, gitDir } = applied.value;
  assert.equal(typeof gitDir, 'string');
  assert.match(relative(repo, gitDir), /^\.\.\//u);
  assert.equal(git(gitDir, '--git-dir', gitDir, 'cat-file', '-t', tree), 'tree');
});

for (const [name, options, reason] of [
  [
    'the copy has lost its index',
    { forced: true, after: ({ repo }) => rmSync(join(repo, '.git/index')) },
    /index of the copy.*ENOENT/u,
  ],
  [
    'the copy has lost its .git directory',
    { forced: true, after: ({ repo }) => rmSync(join(repo, '.git'), { recursive: true }) },
    /index of the copy.*ENOENT/u,
  ],
  ['the index of the copy is broken', { after: BROKEN_INDEX }, /^git ls-files failed: \S/u],
  [
    'a repository in the copy has no commit, whatever the index says of it',
    {
      after: (copy) => {
        nestedRepository(copy, 'apps/x/sub', { commit: false });
        writeIndexEntry(copy, '160000', 'apps/x/sub');
      },
    },
    /^git add failed: /u,
  ],
  [
    'no --git-dir is given',
    { collectOptions: () => ({ 'git-dir': undefined }) },
    /^--git-dir is required$/u,
  ],
  [
    'the given git directory has no input tree',
    {
      collectOptions: ({ root }) => {
        git(root, 'init', '--quiet', '--bare', 'empty');
        return { 'git-dir': join(root, 'empty') };
      },
    },
    /^git read-tree failed/u,
  ],
  [
    'the given git directory is gone',
    { collectOptions: ({ root }) => ({ 'git-dir': join(root, 'gone') }) },
    /^git read-tree failed/u,
  ],
])
  test(`collect is an error when ${name}`, (t) => {
    const { collected } = copyTrial(t, options);
    assert.equal(collected.exitCode, 2);
    assert.match(collected.value.error, reason);
  });

for (const [name, prepare, reason] of [
  ['is broken', BROKEN_INDEX, /^git ls-files failed: \S/u],
  ['is missing', ({ repo }) => rmSync(join(repo, '.git/index')), /index of the copy.*ENOENT/u],
])
  test(`apply-inputs is an error when the index of the copy ${name}`, (t) => {
    const { applied } = copyTrial(t, { prepare });
    assert.equal(applied.exitCode, 2);
    assert.match(applied.value.error, reason);
  });

// A repository of its own stays in the list whatever the copy's .gitmodules says of it.
const gitmodules = (ignore) => (copy) => {
  nestedRepository(copy, 'apps/x/sub');
  copy.write(
    'repo/.gitmodules',
    `[submodule "sub"]\n\tpath = apps/x/sub\n\turl = ./sub\n${ignore ? `\tignore = ${ignore}\n` : ''}`,
  );
};
for (const [name, after, expected] of [
  ['no .gitmodules', (copy) => nestedRepository(copy, 'apps/x/sub'), []],
  ['a .gitmodules without an ignore line', gitmodules(), ['.gitmodules=null']],
  ['ignore = all in .gitmodules', gitmodules('all'), ['.gitmodules=null']],
  [
    'ignore = all in .gitmodules and the repository added to the index',
    (copy) => {
      gitmodules('all')(copy);
      copy.git('add', '-A');
    },
    ['.gitmodules=null'],
  ],
])
  test(`collect lists a new repository by its directory with ${name}`, (t) => {
    assert.deepEqual(changed(copyTrial(t, { after })), [...expected, ...WORK, 'apps/x/sub=x']);
  });

// git goes on without what permissions hide from it, says so on stderr and exits 0. Each case below collects from one
// copy, with one path at each mode in turn; the mode is given back before the next one and before the copy is removed.
// root reads past every mode, so there is nothing to see as root.
const UNREADABLE = { skip: process.getuid?.() === 0 && 'root reads past the permissions' };
const withMode = async (path, mode, work) => {
  const before = statSync(path).mode & 0o777;
  chmodSync(path, mode);
  try {
    return await work();
  } finally {
    chmodSync(path, before);
  }
};
const collectAgain = async ({ applied, repo }) => {
  const { tree, gitDir } = applied.value;
  const run = await inContainer('collect', [
    ...['--repo', repo, '--tree', tree, '--git-dir', gitDir, '--plans', '.artifacts'],
  ]);
  return { collected: { exitCode: run.exitCode, value: JSON.parse(run.stdout) } };
};
const octal = (mode) => mode.toString(8).padStart(3, '0');
const NEW_BELOW = (copy) => copy.write('repo/apps/x/fresh/deep/in.txt', 'new\n');

for (const { name, work, path, modes, says, expected } of [
  {
    name: 'a new directory',
    work: (copy) => copy.write('repo/apps/x/fresh/in.txt', 'new\n'),
    path: 'apps/x/fresh',
    modes: [0o000, 0o311, 0o444, 0o644],
    says: /apps\/x\/fresh\//u,
    expected: ['apps/x/fresh/in.txt=x'],
  },
  {
    name: 'the directory above a new one',
    work: NEW_BELOW,
    path: 'apps/x/fresh',
    modes: [0o000, 0o444, 0o644],
    says: /apps\/x\/fresh\//u,
    expected: ['apps/x/fresh/deep/in.txt=x'],
  },
  {
    name: 'the directory of a changed tracked file',
    work: (copy) => copy.write('repo/apps/y/c.txt', 'changed c\n'),
    path: 'apps/y',
    modes: [0o000, 0o311, 0o444, 0o644],
    says: /apps\/y\//u,
    expected: ['apps/y/c.txt=y'],
  },
  {
    name: 'the directory of a removed tracked file',
    work: ({ repo }) => rmSync(join(repo, 'apps/y/c.txt')),
    path: 'apps/y',
    modes: [0o000, 0o311, 0o444, 0o644],
    says: /apps\/y\//u,
    expected: ['apps/y/c.txt=y'],
  },
  {
    name: 'a tracked directory nobody changed',
    path: 'apps/y',
    modes: [0o000, 0o444],
    says: /apps\/y\//u,
    expected: [],
  },
  {
    name: 'an empty directory',
    work: ({ repo }) => mkdirSync(join(repo, 'apps/x/none')),
    path: 'apps/x/none',
    modes: [0o000],
    says: /apps\/x\/none\//u,
    expected: [],
  },
  {
    name: 'the copy itself',
    work: (copy) => copy.write('repo/apps/y/c.txt', 'changed c\n'),
    path: '.',
    modes: [0o000, 0o311, 0o444, 0o644],
    says: /\/repo: \S.*EACCES|open directory '\.'/u,
    expected: ['apps/y/c.txt=y'],
  },
  {
    name: 'a changed file',
    work: (copy) => copy.write('repo/apps/y/c.txt', 'changed c\n'),
    path: 'apps/y/c.txt',
    modes: [0o000],
    says: /apps\/y\/c\.txt/u,
    expected: ['apps/y/c.txt=y'],
  },
])
  test(`collect is an error when permissions hide ${name}`, UNREADABLE, async (t) => {
    const trial = copyTrial(t, { idle: true, after: work });
    for (const mode of modes)
      await t.test(`at ${octal(mode)}`, async () => {
        const { collected } = await withMode(join(trial.repo, path), mode, () =>
          collectAgain(trial),
        );
        assert.equal(collected.exitCode, 2, JSON.stringify(collected.value));
        assert.match(collected.value.error, says);
      });
    await t.test('and lists it with the mode given back', async () => {
      assert.deepEqual(changed(await collectAgain(trial)), expected);
    });
  });

test(
  'collect does not look into an ignored directory, whatever its mode',
  UNREADABLE,
  async (t) => {
    const trial = copyTrial(t, { after: (copy) => copy.write('repo/dist/out.txt', 'ignored\n') });
    for (const mode of [0o000, 0o444])
      await t.test(`at ${octal(mode)}`, async () => {
        const again = await withMode(join(trial.repo, 'dist'), mode, () => collectAgain(trial));
        assert.deepEqual(changed(again), WORK);
      });
  },
);

test(
  'apply-inputs is an error when permissions hide a directory of the copy',
  UNREADABLE,
  async (t) => {
    const { repo } = copyTrial(t, {
      idle: true,
      after: (copy) => copy.write('repo/apps/x/fresh/in.txt', 'new\n'),
    });
    const apply = () => inContainer('apply-inputs', ['--repo', repo], { stdin: '{"inputs":[]}' });
    for (const [path, mode] of [
      ['apps/x/fresh', 0o000],
      ['apps/x/fresh', 0o311],
      ['apps/y', 0o311],
      ['apps/y', 0o444],
    ])
      await t.test(`${path} at ${octal(mode)}`, async () => {
        const { exitCode, stdout } = await withMode(join(repo, path), mode, apply);
        assert.equal(exitCode, 2, stdout);
        assert.ok(JSON.parse(stdout).error.includes(`${path}/`), stdout);
      });
    await t.test('and none with the modes given back', async () => {
      assert.equal((await apply()).exitCode, 0);
    });
  },
);

// A copy whose ignored artifacts root holds two run plans, `a` and `b`; `work` may change what is there. The report
// names both lists by path.
const RUN_PLAN = '{"schema":"evidence-selector-run-plan/v1","mode":"select","reason":"index"}';
const PLAN_A = '.artifacts/a/run-plan.json';
const PLAN_B = '.artifacts/b/run-plan.json';
const planTrial = (t, work) =>
  copyTrial(t, {
    idle: true,
    prepare: ({ write }) => write('repo/.gitignore', 'dist\nkept.log\n.artifacts\n'),
    after: (copy) => {
      for (const path of [PLAN_A, PLAN_B]) copy.write(`repo/${path}`, RUN_PLAN);
      work?.(copy);
    },
  });
const plansOf = ({ collected }) => {
  assert.equal(collected.exitCode, 0, collected.value.error);
  const { runPlans, unreadRunPlans } = collected.value;
  return { read: runPlans.map(({ path }) => path), unread: unreadRunPlans };
};

test('collect names the places where permissions hide a run plan', UNREADABLE, async (t) => {
  const trial = planTrial(t);
  for (const [path, mode, read, unread] of [
    ['.artifacts/b', 0o000, [PLAN_A], ['.artifacts/b']],
    ['.artifacts/b', 0o311, [PLAN_A], ['.artifacts/b']],
    ['.artifacts/b', 0o444, [PLAN_A], [PLAN_B]],
    ['.artifacts', 0o000, [], ['.artifacts']],
    ['.artifacts', 0o444, [], ['.artifacts/a', '.artifacts/b']],
    [PLAN_B, 0o000, [PLAN_A], [PLAN_B]],
  ])
    await t.test(`${path} at ${octal(mode)}`, async () => {
      const again = await withMode(join(trial.repo, path), mode, () => collectAgain(trial));
      assert.deepEqual(plansOf(again), { read, unread });
    });
  await t.test('and reads them with the modes given back', async () => {
    assert.deepEqual(plansOf(await collectAgain(trial)), { read: [PLAN_A, PLAN_B], unread: [] });
  });
});

test('collect names a run plan that is cut short or whose link leads nowhere', async (t) => {
  for (const [name, work] of [
    ['cut short', ({ write }) => write(`repo/${PLAN_B}`, RUN_PLAN.slice(0, 60))],
    [
      'a link that leads nowhere',
      ({ repo }) => {
        rmSync(join(repo, PLAN_B));
        symlinkSync('gone.json', join(repo, PLAN_B));
      },
    ],
  ])
    await t.test(name, (t) => {
      assert.deepEqual(plansOf(planTrial(t, work)), { read: [PLAN_A], unread: [PLAN_B] });
    });
});

test('collect reads the run plans of a root that is a link, and none when it leads nowhere', async (t) => {
  for (const [name, target, read] of [
    ['to a directory', 'moved', [PLAN_A, PLAN_B]],
    ['to nothing', 'gone', []],
  ])
    await t.test(name, (t) => {
      const trial = planTrial(t, ({ root, repo }) => {
        renameSync(join(repo, '.artifacts'), join(root, 'moved'));
        symlinkSync(join(root, target), join(repo, '.artifacts'));
      });
      assert.deepEqual(plansOf(trial), { read, unread: [] });
    });
});

test('collect reads a run plan through its link', (t) => {
  const trial = planTrial(t, ({ root, repo, write }) => {
    write('elsewhere/plan.json', RUN_PLAN);
    rmSync(join(repo, PLAN_B));
    symlinkSync(join(root, 'elsewhere/plan.json'), join(repo, PLAN_B));
  });
  assert.deepEqual(plansOf(trial), { read: [PLAN_A, PLAN_B], unread: [] });
});

// What is no run plan: another JSON file, a broken one without the name of the schema, a directory behind a link,
// whatever its name, and a root that does not exist.
const NO_PLAN = [
  [
    'other files',
    ({ write }) => {
      write('repo/.artifacts/c/other.json', '{"schema":"other/v1"}');
      write('repo/.artifacts/c/broken.json', '{"schema":"oth');
      write('repo/.artifacts/c/empty.json', '');
      write('repo/.artifacts/c/notes.txt', RUN_PLAN);
    },
    [PLAN_A, PLAN_B],
  ],
  [
    'links to directories',
    ({ root, repo, write }) => {
      write('elsewhere/run-plan.json', RUN_PLAN);
      for (const name of ['moved', 'moved.json'])
        symlinkSync(join(root, 'elsewhere'), join(repo, '.artifacts', name));
    },
    [PLAN_A, PLAN_B],
  ],
  ['no root', ({ repo }) => rmSync(join(repo, '.artifacts'), { recursive: true }), []],
];
for (const [name, work, read] of NO_PLAN) {
  test(`collect lists no run plan for ${name}`, (t) => {
    assert.deepEqual(plansOf(planTrial(t, work)).read, read);
  });
  test(`collect takes ${name} for nothing unread`, (t) => {
    assert.deepEqual(plansOf(planTrial(t, work)).unread, []);
  });
}

// The words of git are told apart by their text, so the git of the runner must speak one language wherever it runs.
// This stand-in says nothing a reader of English could tell unless LC_ALL is C.
test('collect tells the words of a git that speaks another language', UNREADABLE, async (t) => {
  const bin = mkdtempSync(join(tmpdir(), 'eval-git-language-'));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  writeFileSync(
    join(bin, 'git'),
    '#!/bin/sh\nPATH=${PATH#*:}\n[ "$LC_ALL" = C ] && exec git "$@"\nexec git "$@" 2>/dev/null\n',
    { mode: 0o755 },
  );
  let blocked;
  let trial;
  try {
    trial = copyTrial(t, {
      env: { PATH: `${bin}:${process.env.PATH}` },
      after: ({ repo }) => {
        blocked = join(repo, 'apps/y');
        chmodSync(blocked, 0o000);
      },
    });
  } finally {
    if (blocked) chmodSync(blocked, 0o755);
  }
  assert.equal(trial.collected.exitCode, 2);
  assert.match(trial.collected.value.error, /apps\/y\//u);
});

// The names hold the words of the two lines that are errors, and git writes them inside a warning about line endings.
test('collect takes a warning about line endings or a new repository for no error', (t) => {
  const warned = copyTrial(t, {
    after: (copy) => {
      copy.write('repo/.gitattributes', 'apps/x/* text eol=crlf\n');
      copy.write("repo/apps/x/warning: could not open directory 'a'", 'lf\n');
      copy.write('repo/apps/x/x: Permission denied', 'lf\n');
      nestedRepository(copy, 'apps/x/sub');
    },
  });
  assert.deepEqual(changed(warned), [
    '.gitattributes=null',
    WORK[0],
    WORK[1],
    WORK[2],
    'apps/x/sub=x',
    "apps/x/warning: could not open directory 'a'=x",
    'apps/x/x: Permission denied=x',
  ]);
});

test(
  'collect names what permissions hide and none of the other warnings',
  UNREADABLE,
  async (t) => {
    const trial = copyTrial(t, {
      after: (copy) => {
        copy.write('repo/.gitattributes', '*.txt text eol=crlf\n');
        copy.write('repo/apps/z/z.txt', 'lf\n');
      },
    });
    const { collected } = await withMode(join(trial.repo, 'apps/y'), 0o444, () =>
      collectAgain(trial),
    );
    assert.equal(collected.exitCode, 2);
    assert.match(collected.value.error, /apps\/y\/c\.txt: .*apps\/y\/project\.json: /u);
    assert.doesNotMatch(collected.value.error, /CRLF/u);
  },
);

// git keeps a directory open for every level it is in, so a process that may hold few files open stops above the bottom.
test('collect is an error when git cannot open a directory for a reason other than permissions', (t) => {
  const below = `apps/x/${'d/'.repeat(120)}`;
  const trial = copyTrial(t, {
    idle: true,
    after: (copy) => copy.write(`repo/${below}in.txt`, 'new\n'),
  });
  assert.deepEqual(changed(trial), [`${below}in.txt=x`]);
  const { tree, gitDir } = trial.applied.value;
  const limited = spawnSync(
    '/bin/sh',
    [
      ...['-c', 'ulimit -n 64; exec "$@"', 'sh', process.execPath, IN_CONTAINER_SCRIPT, 'collect'],
      ...['--repo', trial.repo, '--tree', tree, '--git-dir', gitDir, '--plans', '.artifacts'],
    ],
    { encoding: 'utf8' },
  );
  assert.equal(limited.status, 2, limited.stdout);
  assert.match(JSON.parse(limited.stdout).error, /could not open directory 'apps\/x\/d\//u);
});

test('hidden-test refuses a command that is not a non-empty list', async (t) => {
  const { repo } = repository(t);
  // A valid cap, so the command is the only refused field.
  for (const command of [[], 'node check.mjs']) {
    const refused = await inContainer('hidden-test', ['--repo', repo], {
      stdin: JSON.stringify({
        target: 'check.mjs',
        contentBase64: encoded('x'),
        command,
        seconds: 5,
      }),
    });
    assert.deepEqual(
      [refused.exitCode, JSON.parse(refused.stdout).error],
      [2, 'command must be a list'],
      JSON.stringify(command),
    );
  }
});

// A process that leaves a child of its own running: the child writes its pid to `pidFile` (and keeps `stdio`), then
// the parent stays (`stay`) or exits with `exit`.
const familyScript = (pidFile, { stay, exit = 0, stdio = 'ignore' }) => `
const { spawn } = require('node:child_process');
const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: '${stdio}' });
require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(child.pid));
let input = '';
process.stdin.on('data', (chunk) => (input += chunk));
process.stdin.on('end', () => process.stdout.write('got ' + input + '\\n'));
${stay ? 'setInterval(() => {}, 1000);' : `setTimeout(() => process.exit(${exit}), 200);`}
`;

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function ended(pidFile) {
  const pid = Number(readFileSync(pidFile, 'utf8'));
  for (let waited = 0; waited < 5000 && alive(pid); waited += 100)
    await new Promise((done) => setTimeout(done, 100));
  return !alive(pid);
}

test('hidden-test needs a cap and ends the whole process group at it', async (t) => {
  const { repo } = repository(t);
  const pidFile = join(repo, 'child.pid');
  const stdin = (extra) =>
    JSON.stringify({
      target: 'check.cjs',
      contentBase64: encoded(familyScript(pidFile, { stay: true })),
      command: ['node', 'check.cjs'],
      ...extra,
    });
  for (const seconds of [undefined, 0, 1.5, '1'])
    assert.equal(
      (await inContainer('hidden-test', ['--repo', repo], { stdin: stdin({ seconds }) })).exitCode,
      2,
      String(seconds),
    );
  const started = Date.now();
  const capped = await inContainer('hidden-test', ['--repo', repo], {
    stdin: stdin({ seconds: 1 }),
  });
  assert.ok(Date.now() - started < 8000);
  assert.equal(capped.exitCode, 0);
  const value = JSON.parse(capped.stdout);
  assert.deepEqual([value.exitCode, value.timedOut], [null, true]);
  assert.ok(await ended(pidFile), 'the child of the hidden test outlived the cap');
});

test('hidden-test reports the exit and log of a test within its cap and ends what it left', async (t) => {
  const { repo } = repository(t);
  const pidFile = join(repo, 'child.pid');
  const done = await inContainer('hidden-test', ['--repo', repo], {
    stdin: JSON.stringify({
      target: 'check.cjs',
      contentBase64: encoded(familyScript(pidFile, { stay: false, exit: 3, stdio: 'inherit' })),
      command: ['node', 'check.cjs'],
      seconds: 60,
    }),
  });
  const value = JSON.parse(done.stdout);
  assert.deepEqual([value.exitCode, value.timedOut], [3, false]);
  assert.equal(Buffer.from(value.logBase64, 'base64').toString('utf8'), 'got \n');
  assert.ok(await ended(pidFile), 'a process the hidden test left kept running');
});

// What an executor may leave where the hidden test goes.
const hiddenTarget = async (repo, target) => {
  const { exitCode, stdout } = await inContainer('hidden-test', ['--repo', repo], {
    stdin: JSON.stringify({
      ...{ target, contentBase64: encoded(''), seconds: 60 },
      command: [process.execPath, target],
    }),
  });
  return { exitCode, value: JSON.parse(stdout) };
};
test('hidden-test says where and why the test file cannot be written', async (t) => {
  for (const [name, target, leave, code] of [
    ['a directory of its name', 'check.cjs', (path) => mkdirSync(path), 'EISDIR'],
    [
      'a file for its directory',
      'a/check.cjs',
      (path) => writeFileSync(dirname(path), ''),
      'EEXIST',
    ],
    [
      'a file above its directory',
      'a/b/check.cjs',
      (path) => writeFileSync(dirname(dirname(path)), ''),
      'ENOTDIR',
    ],
  ])
    await t.test(name, async (t) => {
      const { repo } = repository(t);
      leave(join(repo, target));
      assert.deepEqual(await hiddenTarget(repo, target), {
        exitCode: 2,
        value: { error: `the hidden test cannot be written at ${target} (${code})` },
      });
    });
});

test('hidden-test says that permissions keep the test file out', UNREADABLE, async (t) => {
  const { repo } = repository(t);
  const directory = join(repo, 'closed');
  mkdirSync(directory);
  const closed = await withMode(directory, 0o555, () => hiddenTarget(repo, 'closed/check.cjs'));
  assert.deepEqual(closed, {
    exitCode: 2,
    value: { error: 'the hidden test cannot be written at closed/check.cjs (EACCES)' },
  });
  const open = await hiddenTarget(repo, 'closed/check.cjs');
  assert.deepEqual([open.exitCode, open.value.exitCode, open.value.error], [0, 0, null]);
});

// The look at the way fails here before a write does: nothing below a directory of mode 000 can be seen.
test('hidden-test says that permissions hide the way to the test file', UNREADABLE, async (t) => {
  const { repo } = repository(t);
  mkdirSync(join(repo, 'closed/in'), { recursive: true });
  const hidden = await withMode(join(repo, 'closed'), 0o000, () =>
    hiddenTarget(repo, 'closed/in/check.cjs'),
  );
  assert.deepEqual(hidden, {
    exitCode: 2,
    value: { error: 'the hidden test cannot be written at closed/in/check.cjs (EACCES)' },
  });
  assert.deepEqual(readdirSync(join(repo, 'closed/in')), []);
});

// The hidden test of the cases below exits 3, so a test that ran tells itself from an empty one. The command has a process
// of its own and a limit, because a write to a FIFO that nobody reads does not end.
const CHECK = 'a/b/check.cjs';
const answerOf = (repo) => {
  const { status, stdout } = spawnSync(
    process.execPath,
    [IN_CONTAINER_SCRIPT, 'hidden-test', '--repo', repo],
    {
      input: JSON.stringify({
        ...{ target: CHECK, contentBase64: encoded('process.exit(3);\n'), seconds: 2 },
        command: [process.execPath, CHECK],
      }),
      encoding: 'utf8',
      timeout: 10_000,
      killSignal: 'SIGKILL',
    },
  );
  return stdout ? { exitCode: status, value: JSON.parse(stdout) } : 'no answer in 10 seconds';
};
// Everything below a path but git's own files: the content of a file, the target of a link.
const contentsOf = (path) => {
  const found = lstatSync(path);
  if (found.isSymbolicLink()) return `link to ${readlinkSync(path)}`;
  if (found.isFile()) return readFileSync(path, 'utf8');
  if (!found.isDirectory()) return 'special file';
  const names = readdirSync(path).filter((name) => name !== '.git');
  return Object.fromEntries(names.map((name) => [name, contentsOf(join(path, name))]));
};
const commitAll = (repo) => {
  git(repo, 'add', '-A');
  git(repo, 'commit', '--quiet', '-m', 'more of the base');
};
const madeDirectory = (path) => {
  mkdirSync(path, { recursive: true });
  return path;
};
// A case of the place itself: its directory is there.
const atCheck = (leave) => (context) => {
  madeDirectory(dirname(context.path));
  return leave(context);
};
const fifo = (path) => assert.equal(spawnSync('mkfifo', [path]).status, 0);
// The file of a socket outlives its process when that is killed. A socket path has a short limit, so it is bound by its
// name alone.
const socket = (path) => {
  const code = `require('node:net').createServer().listen(process.argv[1], () => process.kill(process.pid, 'SIGKILL'))`;
  spawnSync(process.execPath, ['-e', code, basename(path)], { cwd: dirname(path) });
  assert.ok(lstatSync(path).isSocket());
};

// What an executor, or the base, may have on the way to the hidden test that leads a write out of the files the copy has of
// its own, and the place the answer names.
for (const [name, place, leave] of [
  ['a link to /dev/null', CHECK, atCheck(({ path }) => symlinkSync('/dev/null', path))],
  [
    'a link to /dev/null for a file of the base',
    CHECK,
    atCheck(({ repo, path }) => {
      writeFileSync(path, 'old\n');
      commitAll(repo);
      rmSync(path);
      symlinkSync('/dev/null', path);
    }),
  ],
  [
    'a link to a file of the copy',
    CHECK,
    atCheck(({ repo, path }) => symlinkSync(join(repo, 'root.txt'), path)),
  ],
  [
    'a link to a file outside the copy',
    CHECK,
    atCheck(({ root, path }) => {
      writeFileSync(join(root, 'outside.txt'), 'outside\n');
      symlinkSync(join(root, 'outside.txt'), path);
    }),
  ],
  ['a link to a missing file', CHECK, atCheck(({ path }) => symlinkSync('missing.cjs', path))],
  ['a link to a directory', CHECK, atCheck(({ path }) => symlinkSync('../../apps', path))],
  ['a link to itself', CHECK, atCheck(({ path }) => symlinkSync('check.cjs', path))],
  [
    'a hard link to a file of the copy',
    CHECK,
    atCheck(({ repo, path }) => linkSync(join(repo, 'root.txt'), path)),
  ],
  [
    'a file of the base that has a name outside the copy too',
    CHECK,
    atCheck(({ root, repo, path }) => {
      writeFileSync(path, 'old\n');
      commitAll(repo);
      linkSync(path, join(root, 'backup'));
    }),
  ],
  ['a FIFO that nobody reads', CHECK, atCheck(({ path }) => fifo(path))],
  [
    'a FIFO that a process reads',
    CHECK,
    atCheck(({ path }) => {
      fifo(path);
      const reader = spawn('cat', [path], { stdio: 'ignore' });
      return () => reader.kill('SIGKILL');
    }),
  ],
  ['a socket', CHECK, atCheck(({ path }) => socket(path))],
  [
    'its directory as a link to the one beside it',
    'a/b',
    ({ repo }) => {
      madeDirectory(join(repo, 'a/moved'));
      symlinkSync('moved', join(repo, 'a/b'));
    },
  ],
  [
    'its directory as a link of the base',
    'a/b',
    ({ repo }) => {
      writeFileSync(join(madeDirectory(join(repo, 'a/moved')), 'keep.txt'), 'keep\n');
      symlinkSync('moved', join(repo, 'a/b'));
      commitAll(repo);
    },
  ],
  [
    'its directory as a link to one outside the copy',
    'a/b',
    ({ root, repo }) => {
      madeDirectory(join(repo, 'a'));
      symlinkSync(madeDirectory(join(root, 'outside')), join(repo, 'a/b'));
    },
  ],
  [
    'its directory as a link to a missing one',
    'a/b',
    ({ repo }) => {
      madeDirectory(join(repo, 'a'));
      symlinkSync('missing', join(repo, 'a/b'));
    },
  ],
  [
    'a link above its directory, which is missing',
    'a',
    ({ repo }) => {
      madeDirectory(join(repo, 'moved'));
      symlinkSync('moved', join(repo, 'a'));
    },
  ],
  [
    'the copy as a link',
    'the copy',
    ({ root, repo }) => {
      renameSync(repo, join(root, 'moved'));
      symlinkSync('moved', repo);
    },
  ],
])
  test(`hidden-test does not write through ${name}`, (t) => {
    const { root, repo } = repository(t);
    const end = leave({ root, repo, path: join(repo, CHECK) });
    if (end) t.after(end);
    const before = contentsOf(root);
    assert.deepEqual(answerOf(repo), {
      exitCode: 2,
      value: {
        error: `the hidden test cannot be written at ${CHECK} (${place} is a link or a special file)`,
      },
    });
    assert.deepEqual(contentsOf(root), before, 'nothing is made or changed');
  });

for (const [name, leave] of [
  ['nothing is there', () => {}],
  ['its directory is there', atCheck(() => {})],
  ['a file of its name is there', atCheck(({ path }) => writeFileSync(path, 'mine\n'))],
  [
    'a file of the base is there',
    atCheck(({ repo, path }) => {
      writeFileSync(path, 'old\n');
      commitAll(repo);
    }),
  ],
  [
    'links are beside the way',
    atCheck(({ repo, path }) => {
      symlinkSync('b', join(repo, 'a/c'));
      symlinkSync('/dev/null', join(dirname(path), 'other.cjs'));
    }),
  ],
])
  test(`hidden-test writes and runs the test when ${name}`, (t) => {
    const { root, repo } = repository(t);
    leave({ root, repo, path: join(repo, CHECK) });
    const { exitCode, value } = answerOf(repo);
    assert.deepEqual([exitCode, value.exitCode, value.error], [0, 3, null]);
  });

test('hidden-test tells a command that did not start from one that a signal or an exit ended', async (t) => {
  const { repo } = repository(t);
  const answer = async (...command) => {
    const { exitCode, stdout } = await inContainer('hidden-test', ['--repo', repo], {
      stdin: JSON.stringify({ target: 'x.cjs', contentBase64: encoded(''), command, seconds: 60 }),
    });
    assert.equal(exitCode, 0, stdout);
    const { logBase64, ...value } = JSON.parse(stdout);
    return { ...value, log: Buffer.from(logBase64, 'base64').toString('utf8') };
  };
  const ended = { exitCode: null, signal: null, error: null, timedOut: false, log: '' };
  assert.deepEqual(await answer('no-such-command'), {
    ...ended,
    error: 'spawn no-such-command ENOENT',
  });
  // Node throws this error at the call and reports the one above as an event.
  assert.deepEqual(await answer('./x.cjs/check'), { ...ended, error: 'spawn ENOTDIR' });
  assert.deepEqual(await answer('sh', '-c', 'echo started; kill -TERM $$'), {
    ...ended,
    signal: 'SIGTERM',
    log: 'started\n',
  });
  assert.deepEqual(await answer('sh', '-c', 'exit 9'), { ...ended, exitCode: 9 });
});

const wrapper = (args, input = '') =>
  spawnSync(process.execPath, [IN_CONTAINER_SCRIPT, 'executor', ...args], {
    input,
    encoding: 'utf8',
    timeout: 20_000,
  });

test('the executor wrapper passes stdin, stdout and the exit through and ends the group at the cap', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'eval-executor-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const usage = 'usage: executor --seconds <cap> -- <command…>\n';
  for (const args of [
    ['--', 'node'],
    ['--seconds', '1', 'node'],
    ['--seconds', '1', '--'],
    ['--cap', '1', '--', process.execPath, '-e', ''],
    ['--seconds', '1', 'x', process.execPath, '-e', ''],
  ]) {
    const refused = wrapper(args);
    assert.deepEqual([refused.status, refused.stderr], [2, usage], JSON.stringify(args));
  }
  assert.equal(wrapper(['--seconds', '0', '--', 'node']).status, 2, 'a cap below 1 second');
  // The shortest call: one command word and no arguments.
  assert.equal(wrapper(['--seconds', '60', '--', 'true']).status, 0);

  const exited = wrapper(['--seconds', '60', '--', process.execPath, '-e', 'process.exit(3)']);
  assert.equal(exited.status, 3);

  const pidFile = join(root, 'capped.pid');
  const started = Date.now();
  const capped = wrapper(
    ['--seconds', '1', '--', process.execPath, '-e', familyScript(pidFile, { stay: true })],
    'the prompt',
  );
  assert.ok(Date.now() - started < 8000);
  assert.equal(capped.status, 124, 'the wrapper exit at the cap (README)');
  assert.equal(capped.stdout, 'got the prompt\n');
  assert.ok(await ended(pidFile), 'the child of the executor outlived the cap');

  // A process the executor leaves holding stdout is ended when the executor exits, so the stream closes.
  const leftFile = join(root, 'left.pid');
  const left = wrapper([
    '--seconds',
    '60',
    '--',
    process.execPath,
    '-e',
    familyScript(leftFile, { stay: false, stdio: 'inherit' }),
  ]);
  assert.equal(left.status, 0);
  assert.ok(await ended(leftFile), 'a process the executor left kept running');
});

test('the answer server denies a call of another tool or a request without a question list', async () => {
  const asked = [];
  const denied = [];
  const host = {
    ask: async (input) => {
      asked.push(input);
      return { answers: {} };
    },
    deny: (name) => denied.push(name),
  };
  const call = (name, args) =>
    handleMessage(
      { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name, arguments: args } },
      host,
    );
  const other = await call('other', { tool_name: QUESTION_TOOL, input: { questions } });
  assert.equal(other.result.isError, true);
  const nameless = await call(ANSWER_TOOL, { input: { questions } });
  assert.equal(nameless.result.isError, true);
  for (const args of [
    { tool_name: 'Bash', input: { command: 'ls', questions } },
    { tool_name: QUESTION_TOOL, input: {} },
  ])
    assert.equal(
      JSON.parse((await call(ANSWER_TOOL, args)).result.content[0].text).behavior,
      'deny',
    );
  assert.deepEqual(asked, []);
  assert.deepEqual(denied, ['Bash', QUESTION_TOOL]);
});

// A server that does not answer fails the test at its time limit instead of holding the test process open.
test(
  'the answer server answers MCP messages when Claude Code starts it as a process',
  { timeout: 20_000 },
  async (t) => {
    const child = spawn(
      process.execPath,
      [join(import.meta.dirname, 'container/answer-server.mjs')],
      {
        stdio: ['pipe', 'pipe', 'inherit'],
      },
    );
    t.after(() => child.kill());
    const lines = [];
    const done = new Promise((resolveDone) => {
      createInterface({ input: child.stdout }).on('line', (line) => {
        lines.push(JSON.parse(line));
        if (lines.length === 2) {
          child.stdin.end();
          resolveDone();
        }
      });
    });
    child.stdin.write(
      `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })}\n`,
    );
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })}\n`);
    await done;
    assert.deepEqual(
      lines.map((line) => line.id),
      [1, 2],
    );
    assert.deepEqual(
      lines[1].result.tools.map((tool) => tool.name),
      [ANSWER_TOOL],
    );
  },
);
