import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { answerPending } from './channels.mjs';
import { handleMessage } from './container/answer-server.mjs';
import { inContainer, preflightFailures } from './container/in-container.mjs';
import {
  ANSWER_ARGS,
  ANSWER_SERVER,
  ANSWER_TOOL,
  CONTAINER,
  DENY_MESSAGE,
  QUESTION_TOOL,
  SIDECAR_DATABASE_URL,
} from './constants.mjs';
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
    [
      {
        claudePreflight: {
          exitCode: 0,
          report: { diagnostics: ['git-branch-unavailable'], baseline: { branch: null } },
        },
      },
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
  const collected = await inContainer('collect', ['--repo', repo, '--tree', tree], {});
  assert.equal(collected.exitCode, 0, collected.stdout);
  const report = JSON.parse(collected.stdout);
  assert.deepEqual(report.changedFiles, [
    { path: 'apps/x/a.txt', project: 'x' },
    { path: 'root.txt', project: null },
  ]);
  assert.match(Buffer.from(report.diffBase64, 'base64').toString('utf8'), /^\+c$/mu);
  assert.deepEqual(report.runPlans, []);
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
