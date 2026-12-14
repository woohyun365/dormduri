import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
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
  const { tree } = JSON.parse(applied.stdout);
  assert.equal(git(repo, 'status', '--porcelain'), '?? inputs/', 'the index is left as it was');
  writeFileSync(join(repo, 'apps/x/a.txt'), 'b\n');
  writeFileSync(join(repo, 'root.txt'), 'c\n');
  const collected = await inContainer(
    'collect',
    ['--repo', repo, '--tree', tree, '--plans', '.artifacts'],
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
  const { tree } = JSON.parse(applied.stdout);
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
    ['--repo', repo, '--tree', tree, '--plans', '.artifacts'],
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
  const { tree } = JSON.parse(applied.stdout);
  const bytes = Buffer.concat([Buffer.from([0, 1, 0]), Buffer.from('key-bytes')]);
  writeFileSync(join(repo, '.gitattributes'), '*.bin diff=encoded\n');
  writeFileSync(join(repo, 'blob.bin'), bytes);
  const collected = await inContainer(
    'collect',
    ['--repo', repo, '--tree', tree, '--plans', '.artifacts'],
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

test('collect finds the nearest project.json and the run plans under the given root', async (t) => {
  const { repo } = repository(t);
  writeFileSync(join(repo, '.gitignore'), '.artifacts/\n');
  const applied = await inContainer('apply-inputs', ['--repo', repo], {
    stdin: JSON.stringify({ inputs: [] }),
  });
  const { tree } = JSON.parse(applied.stdout);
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
    inContainer('collect', ['--repo', repo, '--tree', tree, ...extra], {});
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

const IN_CONTAINER_SCRIPT = join(import.meta.dirname, 'container/in-container.mjs');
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
