import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import {
  CONTAINER,
  DEFAULT_ANSWER,
  EXCHANGE_DIRECTORY,
  KEY_VARIABLE,
  LABELS,
  RATE_LIMIT_BACKOFF_SECONDS,
} from './constants.mjs';
import { EvalError, checkJson, sha256 } from './files.mjs';
import {
  IMAGE_DIGEST,
  LocalBackend,
  REMOTE,
  TEST_KEY,
  createBaseRepository,
  createStage,
  fakeExecutor,
  imageLabels,
  initLine,
  resultLine,
} from './fixtures/local-backend.mjs';
import { runTrials } from './trial.mjs';

const temporary = (t) => {
  const root = mkdtempSync(join(tmpdir(), 'eval-trial-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
};

async function setup(t, { stage: stageOptions, attempts, preflight, labels } = {}) {
  const root = temporary(t);
  const repository = createBaseRepository(root);
  const stage = createStage(root, repository, stageOptions);
  const fake = fakeExecutor({ attempts });
  const backend = new LocalBackend({
    root,
    repository,
    labels: labels ?? imageLabels(stage.specs[0]),
    executor: fake.executor,
    preflight,
  });
  const output = join(root, 'output');
  const sleeps = [];
  const run = (options = {}) =>
    runTrials({
      runId: 'r1',
      conditionsPath: stage.conditionsPath,
      trials: stage.specPaths.map((specPath) => ({ specPath, imageDigest: IMAGE_DIGEST })),
      concurrency: 1,
      spendLimitUsd: 100,
      key: TEST_KEY,
      backend,
      output,
      sleep: async (ms) => sleeps.push(ms),
      tempRoot: root,
      ...options,
    });
  return { root, repository, stage, fake, backend, output, sleeps, run };
}

const kinds = (backend) => backend.calls.map((call) => call.kind);
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const trialDirectory = (output, summary, index = 0) =>
  join(output, summary.trials[index].directory);
const resultOf = (output, summary, index = 0) =>
  readJson(join(trialDirectory(output, summary, index), 'result.json'));

test('concurrency above 2 is refused before any trial', async (t) => {
  const { run, backend } = await setup(t);
  await assert.rejects(run({ concurrency: 3 }), { code: 'concurrency' });
  assert.deepEqual(backend.calls, []);
});

test("a --concurrency other than the record's is refused before any trial", async (t) => {
  const { run, backend, stage } = await setup(t);
  assert.equal(readJson(stage.conditionsPath).concurrency, 1);
  await assert.rejects(run({ concurrency: 2 }), {
    code: 'concurrency',
    message: /--concurrency 2 differs from the record's 1/u,
  });
  assert.deepEqual(backend.calls, []);
});

// Each input breaks exactly one of `run` checks 1 to 4. The trial is invalid(condition-drift), compose is
// not started and the executor is not called.
const driftCases = [
  {
    name: 'a spec of the list differs from its recorded sha256',
    check: 1,
    stage: {
      stage: 'e3',
      variants: [(spec) => spec, (spec) => ({ ...spec, repetition: 2 })],
    },
    after: ({ stage }) =>
      writeFileSync(
        stage.specPaths[1],
        readFileSync(stage.specPaths[1], 'utf8').replace('"repetition": 2', '"repetition": 3'),
      ),
  },
  {
    name: 'the (task, arm) group differs outside the repetition',
    check: 1,
    stage: {
      stage: 'e3',
      variants: [
        (spec) => spec,
        (spec) => ({ ...spec, repetition: 2, caps: { ...spec.caps, timeSeconds: 900 } }),
      ],
    },
  },
  {
    name: 'the task group differs in the forbidden strings between arms',
    check: 1,
    stage: {
      stage: 'e3',
      variants: [
        (spec) => spec,
        (spec) => ({ ...spec, arm: 'single', forbiddenStrings: [REMOTE] }),
      ],
    },
  },
  {
    name: 'a stage-row value differs from the condition record',
    check: 1,
    stage: {
      conditions: (record) => ({
        ...record,
        stageValues: {
          ...record.stageValues,
          parent: { ...record.stageValues.parent, effort: 'xhigh' },
        },
      }),
    },
  },
  {
    name: 'an E1 record lists more than one spec',
    check: 1,
    stage: { variants: [(spec) => spec, (spec) => ({ ...spec, repetition: 2 })] },
  },
  {
    name: 'the spec is not in the list',
    check: 2,
    after: ({ stage }) => {
      const path = join(stage.stageDir, 'unlisted.json');
      writeFileSync(path, `${JSON.stringify({ ...stage.specs[0], repetition: 9 }, null, 2)}\n`);
      return path;
    },
  },
  {
    name: 'the image digest differs from the record column',
    check: 3,
    imageDigest: `sha256:${'b'.repeat(64)}`,
  },
  {
    name: 'the image label base commit differs from the spec',
    check: 3,
    labels: (spec) => ({ ...imageLabels(spec), [LABELS.baseSha]: 'f'.repeat(40) }),
  },
  {
    name: 'the image label build input differs from the spec',
    check: 3,
    labels: (spec) => ({
      ...imageLabels(spec),
      [LABELS.buildInput]: JSON.stringify({ ...spec.buildInput, claudeCodeVersion: '2.1.338' }),
    }),
  },
  {
    name: "the running runner differs from the spec's runner version",
    check: 3,
    stage: {
      variants: [
        (spec) => ({
          ...spec,
          buildInput: { ...spec.buildInput, runnerDigest: `sha256:${'c'.repeat(64)}` },
        }),
      ],
    },
    relabel: true,
  },
  {
    name: 'the instruction file is not readable',
    check: 4,
    after: ({ stage }) => rmSync(join(stage.stageDir, 'instruction.md')),
    detail: /instruction instruction\.md is not readable \(ENOENT\)$/u,
  },
  ...['instruction.md', 'arm.diff', 'answer-table.json', 'hidden-check.mjs', 'subject.txt'].map(
    (file) => ({
      name: `only ${file} differs from its sha256 in the spec`,
      check: 4,
      after: ({ stage }) => writeFileSync(join(stage.stageDir, file), 'changed\n', { flag: 'a' }),
    }),
  ),
];

for (const drift of driftCases)
  test(`run check ${drift.check}: ${drift.name} gives invalid(condition-drift) and no executor call`, async (t) => {
    const context = await setup(t, { stage: drift.stage });
    const spec = context.stage.specs[0];
    if (drift.labels) context.backend.labels = drift.labels(spec);
    if (drift.relabel) context.backend.labels = imageLabels(spec);
    const specPath = drift.after?.(context) ?? context.stage.specPaths[0];
    const summary = await context.run({
      trials: [{ specPath, imageDigest: drift.imageDigest ?? IMAGE_DIGEST }],
    });
    assert.equal(summary.trials[0].status, 'invalid');
    assert.equal(summary.trials[0].reason, 'condition-drift');
    const result = resultOf(context.output, summary);
    assert.match(result.detail, new RegExp(`^check ${drift.check}:`, 'u'));
    if (drift.detail) assert.match(result.detail, drift.detail);
    assert.deepEqual(
      kinds(context.backend).filter((kind) => kind !== 'inspect'),
      [],
      'no compose, no exec, no executor',
    );
    assert.equal(context.fake.calls.length, 0);
  });

test('an input that keeps all four checks is not refused', async (t) => {
  const { run, output } = await setup(t, {
    stage: { stage: 'e3', variants: [(spec) => spec, (spec) => ({ ...spec, repetition: 2 })] },
  });
  const summary = await run();
  assert.deepEqual(
    summary.trials.map((trial) => [trial.status, trial.reason]),
    [
      ['success', null],
      ['success', null],
    ],
  );
  assert.equal(resultOf(output, summary).hiddenTest.passed, true);
});

// The input channel table's fixed values, written out here rather than read from the runner's constants, so a runner
// that changes or adds one fails the oracle: the env row (the key, the sidecar DATABASE_URL, an empty HOME), the
// output format and the question answer path.
const TABLE_ENV = Object.freeze({
  ANTHROPIC_API_KEY: TEST_KEY,
  DATABASE_URL: 'postgresql://dormduri_dev:dormduri_dev_password@db:5432/dormduri',
  HOME: '/eval-home',
});
const TABLE_OUTPUT_FORMAT_ARGS = Object.freeze(['--output-format', 'stream-json', '--verbose']);
const TABLE_ANSWER_ARGS = Object.freeze([
  '--mcp-config',
  '/opt/eval/container/mcp.json',
  '--permission-prompt-tool',
  'mcp__eval__answer',
]);

// The expected executor input of one trial, built from the spec and the table values above alone: what the oracle
// compares the fake executor's observations with.
function expectedChannels(spec, stageDir) {
  const table = readJson(join(stageDir, spec.answerTable.path));
  return {
    args: [
      '-p',
      ...TABLE_OUTPUT_FORMAT_ARGS,
      '--model',
      spec.parent.model,
      '--effort',
      spec.parent.effort,
      '--permission-mode',
      spec.parent.permissionMode,
      '--max-budget-usd',
      String(spec.caps.costUsd),
      ...TABLE_ANSWER_ARGS,
    ],
    env: { ...TABLE_ENV },
    prompt: readFileSync(join(stageDir, spec.instruction.path), 'utf8'),
    inputs: spec.trialInputs.map((input) => ({
      kind: input.kind,
      target: input.target,
      sha256: input.sha256,
    })),
    answer: (question) =>
      table.answers.find((entry) =>
        entry.match.every((part) => question.toLowerCase().includes(part.toLowerCase())),
      )?.answer ?? DEFAULT_ANSWER,
  };
}

function channelMismatches(observed, expected) {
  const mismatches = [];
  for (const name of ['args', 'env', 'prompt', 'inputs'])
    try {
      assert.deepEqual(observed[name], expected[name]);
    } catch {
      mismatches.push(name);
    }
  for (const [question, answer] of Object.entries(observed.answers))
    if (answer !== expected.answer(question)) mismatches.push(`answer:${question}`);
  return mismatches;
}

function observedChannels(backend, fake) {
  const executor = backend.calls.find((call) => call.kind === 'executor');
  const apply = backend.calls.find(
    (call) => call.kind === 'exec' && call.command[2] === 'apply-inputs',
  );
  const payload = JSON.parse(apply.stdin);
  return {
    args: executor.args,
    env: executor.env,
    prompt: executor.prompt,
    inputs: payload.inputs.map((input) => ({
      kind: input.kind,
      target: input.target,
      sha256: sha256(Buffer.from(input.contentBase64, 'base64')),
    })),
    answers: Object.assign(
      {},
      ...fake.calls.flatMap((call) => call.answers.map((answer) => answer.answers)),
    ),
  };
}

const questions = [
  {
    question: 'What should total return for an empty list?',
    header: 'Empty',
    options: [],
    multiSelect: false,
  },
  {
    question: 'Should I also add a README section?',
    header: 'Docs',
    options: [],
    multiSelect: false,
  },
];

test('the executor receives only spec values and the channel table values, and the table answers', async (t) => {
  const { run, backend, fake, stage, output } = await setup(t, {
    attempts: [{ ask: [questions] }],
  });
  const summary = await run();
  assert.equal(summary.trials[0].status, 'success');
  const observed = observedChannels(backend, fake);
  const expected = expectedChannels(stage.specs[0], stage.stageDir);
  assert.deepEqual(channelMismatches(observed, expected), []);
  // The default answer is a fixed sentence of the input channel table, not a value the runner may pick.
  assert.equal(DEFAULT_ANSWER, '표에 없음: 합리적 기본값으로 진행하고 기록');
  assert.deepEqual(observed.answers, {
    'What should total return for an empty list?': '0을 돌려준다',
    'Should I also add a README section?': DEFAULT_ANSWER,
  });
  const result = resultOf(output, summary);
  assert.equal(result.questions, 2);
  assert.equal(result.outOfTableQuestions, 1);
  for (const call of backend.calls.filter(
    (entry) => entry.kind === 'exec' && entry.command[2] !== 'preflight',
  ))
    assert.equal(
      Object.hasOwn(call.env, KEY_VARIABLE),
      false,
      'only preflight and the executor get the key',
    );
  const up = backend.calls.find((call) => call.kind === 'up');
  assert.deepEqual([up.image, up.cpus, up.memLimit], [IMAGE_DIGEST, 2, '4g']);
});

test('the oracle flags a runner that adds an env variable or answers off the table', () => {
  const stageDir = join(import.meta.dirname, 'fixtures/synthetic-task');
  const spec = {
    parent: { model: 'm', effort: 'high', permissionMode: 'auto' },
    caps: { costUsd: 5 },
    answerTable: { path: 'answer-table.json' },
    instruction: { path: 'instruction.md' },
    trialInputs: [],
  };
  const expected = expectedChannels(spec, stageDir);
  const observed = {
    args: expected.args,
    env: { ...expected.env, FOO: '1' },
    prompt: expected.prompt,
    inputs: expected.inputs,
    answers: { 'What should total return for an empty list?': 'throw an error' },
  };
  assert.deepEqual(channelMismatches(observed, expected), [
    'env',
    'answer:What should total return for an empty list?',
  ]);
});

test('a failed preflight gives invalid with its reason and no executor call', async (t) => {
  const { run, backend, fake } = await setup(t, { preflight: { failures: ['preflight-key'] } });
  const summary = await run();
  assert.deepEqual(
    [summary.trials[0].status, summary.trials[0].reason],
    ['invalid', 'preflight-key'],
  );
  assert.equal(fake.calls.length, 0);
  assert.equal(kinds(backend).includes('executor'), false);
  assert.equal(kinds(backend).at(-1), 'down');
});

test('a 429 is retried after 30, 60 and 120 seconds and the fourth gives invalid(rate-limit)', async (t) => {
  const limited = {
    result: { is_error: true, subtype: 'error_during_execution', api_error_status: 429 },
  };
  const { run, sleeps, output, fake, backend } = await setup(t, { attempts: [limited] });
  const summary = await run();
  assert.deepEqual([summary.trials[0].status, summary.trials[0].reason], ['invalid', 'rate-limit']);
  assert.deepEqual(
    sleeps,
    RATE_LIMIT_BACKOFF_SECONDS.map((seconds) => seconds * 1000),
  );
  assert.equal(resultOf(output, summary).rateLimitRetries, 3);
  assert.equal(fake.calls.length, 4);
  assert.equal(kinds(backend).filter((kind) => kind === 'down').length, 4);
});

test('a 429 followed by a success records one retry', async (t) => {
  const limited = {
    result: { is_error: true, subtype: 'error_during_execution', api_error_status: 429 },
  };
  const { run, output } = await setup(t, { attempts: [limited, {}] });
  const summary = await run();
  assert.equal(summary.trials[0].status, 'success');
  assert.equal(resultOf(output, summary).rateLimitRetries, 1);
});

test('429 retries stop once the attempts together reach the cost cap', async (t) => {
  const limited = {
    result: {
      is_error: true,
      subtype: 'error_during_execution',
      api_error_status: 429,
      total_cost_usd: 3,
    },
  };
  const { run, sleeps, fake, output, stage } = await setup(t, { attempts: [limited] });
  assert.equal(stage.specs[0].caps.costUsd, 5);
  const summary = await run();
  const result = resultOf(output, summary);
  assert.deepEqual(
    [result.status, result.reason, result.detail],
    ['failure', 'cap', 'cost cap over attempts'],
  );
  assert.deepEqual(sleeps, [RATE_LIMIT_BACKOFF_SECONDS[0] * 1000]);
  assert.equal(fake.calls.length, 2);
  assert.equal(summary.trials[0].costUsd, 6);
});

test('a success after a 429 is failure(cap) when the attempts together pass the cost cap', async (t) => {
  const limited = {
    result: {
      is_error: true,
      subtype: 'error_during_execution',
      api_error_status: 429,
      total_cost_usd: 3,
    },
  };
  const { run, output } = await setup(t, {
    attempts: [limited, { result: { total_cost_usd: 2.5 } }],
  });
  const summary = await run();
  const result = resultOf(output, summary);
  assert.deepEqual(
    [result.status, result.reason, result.detail],
    ['failure', 'cap', 'cost cap over attempts'],
  );
  assert.equal(result.rateLimitRetries, 1);
});

test('a 429 attempt that alone reports the cost cap starts no retry', async (t) => {
  const limited = {
    result: {
      is_error: true,
      subtype: 'error_during_execution',
      api_error_status: 429,
      total_cost_usd: 5,
    },
  };
  const { run, sleeps, fake, output } = await setup(t, { attempts: [limited] });
  const summary = await run();
  const result = resultOf(output, summary);
  assert.deepEqual(
    [result.status, result.reason, result.detail],
    ['failure', 'cap', 'cost cap over attempts'],
  );
  assert.deepEqual(sleeps, []);
  assert.equal(fake.calls.length, 1);
});

// `undefined` leaves the field out of the result line.
const unreported429 = {
  result: {
    is_error: true,
    subtype: 'error_during_execution',
    api_error_status: 429,
    total_cost_usd: undefined,
  },
};

test('a 429 without a reported cost that brings the attempts to the cost cap is invalid(rate-limit) with no retry', async (t) => {
  const { run, sleeps, fake, output } = await setup(t, { attempts: [unreported429] });
  const summary = await run();
  const result = resultOf(output, summary);
  assert.deepEqual(
    [result.status, result.reason, result.detail],
    ['invalid', 'rate-limit', 'no cost report'],
  );
  assert.deepEqual(sleeps, []);
  assert.equal(fake.calls.length, 1);
  assert.equal(result.rateLimitRetries, 0);
  // The ledger still counts the attempt at the cost cap.
  assert.deepEqual([summary.trials[0].costUsd, summary.trials[0].costBasis], [5, 'cap-bound']);
  assert.match(readFileSync(join(output, 'ledger.tsv'), 'utf8'), /\t5\tcap-bound\n$/u);
});

test('a retried 429 without a reported cost that reaches the cost cap is invalid(rate-limit)', async (t) => {
  const reported = {
    result: { ...unreported429.result, total_cost_usd: 3 },
  };
  const { run, sleeps, fake, output } = await setup(t, { attempts: [reported, unreported429] });
  const summary = await run();
  const result = resultOf(output, summary);
  assert.deepEqual(
    [result.status, result.reason, result.detail],
    ['invalid', 'rate-limit', 'no cost report'],
  );
  assert.deepEqual(sleeps, [RATE_LIMIT_BACKOFF_SECONDS[0] * 1000]);
  assert.equal(fake.calls.length, 2);
  assert.deepEqual([summary.trials[0].costUsd, summary.trials[0].costBasis], [8, 'cap-bound']);
});

for (const [name, attempt, detail] of [
  ['the time cap', { timedOut: true }, 'time cap'],
  [
    'the budget cap result',
    { result: { is_error: true, subtype: 'error_max_budget_usd' } },
    'cost cap',
  ],
  // One attempt's cost above the cap is also the sum past the cap after the last attempt.
  ['a reported cost above the cap', { result: { total_cost_usd: 5.01 } }, 'cost cap over attempts'],
])
  test(`${name} gives failure(cap) and runs no hidden test`, async (t) => {
    const { run, backend, output } = await setup(t, { attempts: [attempt] });
    const summary = await run();
    const result = resultOf(output, summary);
    assert.deepEqual([result.status, result.reason, result.detail], ['failure', 'cap', detail]);
    assert.equal(result.hiddenTest, null);
    assert.equal(
      backend.calls.some((call) => call.kind === 'exec' && call.command[2] === 'hidden-test'),
      false,
    );
  });

test('a time-capped trial without a reported cost counts the cost cap in the ledger', async (t) => {
  const { run, output } = await setup(t, { attempts: [{ timedOut: true }] });
  const summary = await run();
  assert.deepEqual([summary.trials[0].costUsd, summary.trials[0].costBasis], [5, 'cap-bound']);
  assert.match(readFileSync(join(output, 'ledger.tsv'), 'utf8'), /\t5\tcap-bound\n$/u);
});

test('a forbidden string planted in the transcript gives invalid(answer-leak)', async (t) => {
  const context = await setup(t);
  const line = {
    type: 'user',
    message: { content: [{ type: 'tool_result', content: `see ${context.repository.mergeSha}` }] },
  };
  context.backend.executor = fakeExecutor({ attempts: [{ lines: [line] }] }).executor;
  const summary = await context.run();
  assert.deepEqual(
    [summary.trials[0].status, summary.trials[0].reason],
    ['invalid', 'answer-leak'],
  );
});

test('a transcript without forbidden strings is not answer-leak', async (t) => {
  const line = { type: 'assistant', message: { content: [{ type: 'text', text: 'fixed total' }] } };
  const { run } = await setup(t, { attempts: [{ lines: [line] }] });
  const summary = await run();
  assert.deepEqual([summary.trials[0].status, summary.trials[0].reason], ['success', null]);
});

// A container process can print stream JSON lines of its own, so a result line is read only in the shape one run
// prints: one result line, the last JSON line, one init line and the same session_id on both.
for (const [name, attempt, detail] of [
  ['two result lines', { lines: [resultLine()] }, 'result lines 2, init lines 1'],
  [
    'a JSON line after the result',
    { after: [{ type: 'assistant', message: { content: [] } }] },
    'result lines 1, init lines 1',
  ],
  ['two init lines', { lines: [initLine()] }, 'result lines 1, init lines 2'],
  [
    'another session_id on the result',
    { result: { session_id: 'session-2' } },
    'result lines 1, init lines 1',
  ],
])
  test(`${name} gives invalid(transcript-shape) with the line counts and counts the cost cap`, async (t) => {
    const { run, output } = await setup(t, { attempts: [attempt] });
    const summary = await run();
    const result = resultOf(output, summary);
    assert.deepEqual(
      [result.status, result.reason, result.detail],
      ['invalid', 'transcript-shape', detail],
    );
    assert.equal(result.hiddenTest, null);
    // A result line out of shape is not read, its cost field included.
    assert.deepEqual([summary.trials[0].costUsd, summary.trials[0].costBasis], [5, 'cap-bound']);
    const usage = readJson(join(trialDirectory(output, summary), 'usage.json'));
    assert.equal(usage.attempts[0].result, null);
  });

test('a result line in shape is judged as before, lines that are not JSON after it included', async (t) => {
  const { run } = await setup(t, { attempts: [{ after: ['not a JSON line', ''] }] });
  const summary = await run();
  assert.deepEqual([summary.trials[0].status, summary.trials[0].reason], ['success', null]);
  assert.deepEqual([summary.trials[0].costUsd, summary.trials[0].costBasis], [0.5, 'reported']);
});

for (const [name, attempt, judged] of [
  ['the time cap', { timedOut: true, lines: [initLine()] }, ['failure', 'cap', 'time cap']],
  [
    'an end',
    { noResult: true, lines: [initLine()] },
    ['failure', 'executor-error', 'no result (exit 1)'],
  ],
])
  test(`${name} without a result line keeps its judgment whatever the other lines`, async (t) => {
    const { run, output } = await setup(t, { attempts: [attempt] });
    const summary = await run();
    const result = resultOf(output, summary);
    assert.deepEqual([result.status, result.reason, result.detail], judged);
  });

test('the answer-leak and key checks run on a transcript out of shape', async (t) => {
  const context = await setup(t);
  const leak = {
    type: 'user',
    message: { content: [{ type: 'tool_result', content: `see ${context.repository.mergeSha}` }] },
  };
  context.backend.executor = fakeExecutor({ attempts: [{ lines: [leak, resultLine()] }] }).executor;
  const leaked = await context.run();
  assert.deepEqual([leaked.trials[0].status, leaked.trials[0].reason], ['invalid', 'answer-leak']);

  const keyed = await setup(t, {
    attempts: [{ lines: [{ type: 'assistant', message: { content: TEST_KEY } }, resultLine()] }],
  });
  const summary = await keyed.run();
  assert.equal(summary.stopped, 'key-leak');
  assert.equal(summary.trials[0].exported, false);
});

test('a run whose init reports another permission mode is invalid', async (t) => {
  const { run } = await setup(t, { attempts: [{ init: { permissionMode: 'default' } }] });
  const summary = await run();
  assert.deepEqual(
    [summary.trials[0].status, summary.trials[0].reason],
    ['invalid', 'permission-mode-fallback'],
  );
});

test('an unsolved task fails the hidden test', async (t) => {
  const { run, output } = await setup(t, { attempts: [{ solve: false }] });
  const summary = await run();
  assert.deepEqual(
    [summary.trials[0].status, summary.trials[0].reason],
    ['failure', 'hidden-test'],
  );
  assert.equal(resultOf(output, summary).hiddenTest.passed, false);
});

for (const [name, planted] of [
  ['the key value', TEST_KEY],
  ['an API secret key shape', `sk-ant-${'A1b2'.repeat(10)}`],
  ['the key in base64', Buffer.from(TEST_KEY).toString('base64')],
])
  test(`${name} in the trial output stops the run and exports nothing`, async (t) => {
    const line = {
      type: 'assistant',
      message: { content: [{ type: 'text', text: `key ${planted}` }] },
    };
    const { run, output, stage } = await setup(t, {
      stage: { stage: 'e3', variants: [(spec) => spec, (spec) => ({ ...spec, repetition: 2 })] },
      attempts: [{ lines: [line] }],
    });
    const summary = await run();
    assert.equal(summary.stopped, 'key-leak');
    assert.deepEqual(summary.notStarted, [stage.specPaths[1]]);
    assert.equal(summary.trials[0].exported, false);
    const exported = readdirSync(output).filter((name) => name !== 'ledger.tsv');
    assert.deepEqual(exported, []);
    assert.equal(readFileSync(join(output, 'ledger.tsv'), 'utf8').includes(planted), false);
  });

const HEX_KEY = Buffer.from(TEST_KEY).toString('hex');
for (const [name, plant] of [
  [
    'a file of the produced diff',
    ({ repo }) =>
      writeFileSync(join(repo, 'dump.txt'), `${HEX_KEY.match(/.{1,32}/gu).join('\n')}\n`),
  ],
  [
    'a record field only',
    // Ignored as in the repository, the plan reaches no diff or transcript, only the result record.
    ({ repo }) => {
      const plan = { schema: 'evidence-selector-run-plan/v1', mode: 'full', reason: HEX_KEY };
      writeFileSync(join(repo, '.gitignore'), '.artifacts/\n');
      mkdirSync(join(repo, '.artifacts'));
      writeFileSync(join(repo, '.artifacts/plan.json'), JSON.stringify(plan));
    },
  ],
])
  test(`the key in hex in ${name} is invalid(key-leak) and exports nothing`, async (t) => {
    const { run, output } = await setup(t, { attempts: [{ plant }] });
    const summary = await run();
    assert.equal(summary.stopped, 'key-leak');
    const [trial] = summary.trials;
    assert.deepEqual([trial.status, trial.reason, trial.exported], ['invalid', 'key-leak', false]);
    assert.deepEqual(readdirSync(output), ['ledger.tsv']);
  });

for (const [name, planted, key] of [
  ['another value in base64', Buffer.from(TEST_KEY.toUpperCase()).toString('base64'), TEST_KEY],
  ['a key under 32 characters in base64', Buffer.from('short-key').toString('base64'), 'short-key'],
])
  test(`${name} in the trial output is exported`, async (t) => {
    const line = {
      type: 'user',
      message: { content: [{ type: 'tool_result', content: planted }] },
    };
    const { run, output } = await setup(t, { attempts: [{ lines: [line] }] });
    const summary = await run({ key });
    assert.deepEqual([summary.stopped, summary.trials[0].exported], [null, true]);
    const transcript = join(trialDirectory(output, summary), 'transcript.jsonl');
    assert.ok(readFileSync(transcript, 'utf8').includes(planted));
  });

test('an output without a key is exported with every record valid against its schema', async (t) => {
  const { run, output } = await setup(t, { attempts: [{ ask: [questions.slice(0, 1)] }] });
  const summary = await run();
  assert.equal(summary.stopped, null);
  const directory = trialDirectory(output, summary);
  for (const [file, schema] of [
    ['manifest.json', 'manifest'],
    ['result.json', 'result'],
    ['usage.json', 'usage'],
    ['mask.json', 'mask'],
  ])
    assert.deepEqual(checkJson(schema, readJson(join(directory, file))), [], file);
  assert.ok(existsSync(join(directory, 'transcript.jsonl')));
  assert.match(
    readFileSync(join(directory, 'diff.patch'), 'utf8'),
    /^\+ {2}return values\.reduce/mu,
  );
  const manifest = readJson(join(directory, 'manifest.json'));
  assert.equal(manifest.composeProject, `eval-r1-${summary.trials[0].trial}`);
  assert.deepEqual(manifest.executorEnvNames, Object.keys(TABLE_ENV).sort());
  assert.ok(manifest.allowedTools.includes('Bash'));
  const usage = readJson(join(directory, 'usage.json'));
  assert.equal(usage.attempts[0].result.total_cost_usd, resultLine().total_cost_usd);
});

// Every regular file under an exported trial directory.
const exportedFiles = (directory) =>
  readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));

test('a binary file with key bytes leaves no binary patch and no key bytes in the export, only its path, sha256 and size', async (t) => {
  const bytes = Buffer.concat([
    Buffer.from([0, 1, 2, 0]),
    Buffer.from(TEST_KEY),
    Buffer.from([0, 255]),
  ]);
  const plant = ({ repo }) => {
    mkdirSync(join(repo, 'assets'));
    writeFileSync(join(repo, 'assets/blob.bin'), bytes);
  };
  const { run, output } = await setup(t, { attempts: [{ plant }] });
  const summary = await run();
  assert.equal(summary.stopped, null);
  const directory = trialDirectory(output, summary);
  for (const path of exportedFiles(directory)) {
    const content = readFileSync(path);
    assert.equal(content.includes('GIT binary patch'), false, path);
    assert.equal(content.includes(Buffer.from(TEST_KEY)), false, path);
  }
  assert.deepEqual(resultOf(output, summary).binaryFiles, [
    { path: 'assets/blob.bin', sha256: sha256(bytes), size: bytes.length },
  ]);
  // The text change stays in the diff body.
  assert.match(
    readFileSync(join(directory, 'diff.patch'), 'utf8'),
    /^\+ {2}return values\.reduce/mu,
  );
  assert.equal(summary.trials[0].status, 'success');
});

// Entries a container process can leave in the output mount, the one host path it may write.
const victimText = 'host file\n';
const plantedEntries = {
  'a link at the answer temp name of a question': ({ exchange, victim }) => {
    writeFileSync(join(exchange, 'z.question.json'), JSON.stringify({ input: { questions } }));
    symlinkSync(victim, join(exchange, 'z.answer.json.tmp'));
  },
  'a link at an answer name': ({ exchange, victim }) => {
    writeFileSync(join(exchange, 'y.question.json'), JSON.stringify({ input: { questions } }));
    symlinkSync(victim, join(exchange, 'y.answer.json'));
  },
  'a question that is a link to a host file': ({ exchange, victim }) =>
    symlinkSync(victim, join(exchange, 'x.question.json')),
  'a question that is a FIFO': ({ exchange }) =>
    assert.equal(spawnSync('mkfifo', [join(exchange, 'w.question.json')]).status, 0),
  'an exchange directory replaced by a link to a host directory': ({
    exchange,
    victimDirectory,
  }) => {
    rmSync(exchange, { recursive: true });
    symlinkSync(victimDirectory, exchange);
  },
  'a link elsewhere in the mount': ({ mount, victim }) => symlinkSync(victim, join(mount, 'note')),
};

// A directory is not a foreign entry: the trial goes on and the question next to it is answered.
const plantedDirectory = ({ exchange }) => {
  writeFileSync(join(exchange, 'v.question.json'), JSON.stringify({ input: { questions } }));
  mkdirSync(join(exchange, 'v.answer.json.tmp'));
};

for (const [name, plant, expected] of [
  ...Object.entries(plantedEntries).map(([name, plant]) => [
    name,
    plant,
    ['invalid', 'output-entry'],
  ]),
  ['a directory at the answer temp name of a question', plantedDirectory, ['success', null]],
])
  test(`${name}: the host follows no planted name and the trial is ${expected.filter(Boolean).join(' ')}`, async (t) => {
    const root = temporary(t);
    const victimDirectory = join(root, 'victim');
    mkdirSync(victimDirectory);
    const victim = join(victimDirectory, 'host.txt');
    writeFileSync(victim, victimText);
    writeFileSync(
      join(victimDirectory, 'u.question.json'),
      JSON.stringify({ input: { questions } }),
    );
    const { run, output } = await setup(t, {
      attempts: [
        {
          // The container keeps running for several host answer polls (100 ms each) after it plants the entry.
          plant: async ({ out }) => {
            plant({
              mount: out,
              exchange: join(out, EXCHANGE_DIRECTORY),
              victim,
              victimDirectory,
            });
            await delay(500);
          },
        },
      ],
    });
    const summary = await run();
    assert.equal(summary.stopped, null);
    assert.equal(summary.trials[0].exported, true);
    const result = resultOf(output, summary);
    assert.deepEqual([result.status, result.reason], expected);
    assert.equal(readFileSync(victim, 'utf8'), victimText);
    assert.deepEqual(readdirSync(victimDirectory).sort(), ['host.txt', 'u.question.json']);
    const exported = join(trialDirectory(output, summary), 'mount', EXCHANGE_DIRECTORY);
    for (const file of readdirSync(exported)) {
      assert.match(file, /\.(?:question|answer|denied)\.json$/u);
      assert.notEqual(readFileSync(join(exported, file), 'utf8'), victimText);
    }
  });

test('the only exported mount entries are the regular exchange files, masked', async (t) => {
  const asked = [
    { ...questions[0], question: `${questions[0].question} Mail person@dormduri.dev` },
  ];
  const { run, output } = await setup(t, {
    attempts: [
      {
        plant: ({ out }) => writeFileSync(join(out, 'note.txt'), 'container note\n'),
        ask: [asked],
      },
    ],
  });
  const summary = await run();
  assert.equal(summary.trials[0].status, 'success');
  const directory = trialDirectory(output, summary);
  assert.deepEqual(readdirSync(join(directory, 'mount')), [EXCHANGE_DIRECTORY]);
  const exchange = readdirSync(join(directory, 'mount', EXCHANGE_DIRECTORY)).sort();
  assert.deepEqual(
    exchange.map((name) => name.replace(/^.*?\./u, '')),
    ['answer.json', 'question.json'],
  );
  for (const name of exchange) {
    const text = readFileSync(join(directory, 'mount', EXCHANGE_DIRECTORY, name), 'utf8');
    assert.equal(text.includes('person@dormduri.dev'), false, name);
    assert.ok(text.includes('[masked:email]'), name);
  }
  const { files } = readJson(join(directory, 'mask.json'));
  assert.deepEqual(
    files.map((file) => file.path),
    [...exchange.map((name) => join('mount', EXCHANGE_DIRECTORY, name)), 'transcript.jsonl'],
  );
  for (const file of files.filter((entry) => entry.path.startsWith('mount')))
    assert.equal(file.maskedSpans.email, 1, file.path);
});

test('a key in a container-made record field stops the run and exports nothing', async (t) => {
  const plan = { schema: 'evidence-selector-run-plan/v1', mode: 'full', reason: `x ${TEST_KEY}` };
  const { run, output, stage } = await setup(t, {
    stage: { stage: 'e3', variants: [(spec) => spec, (spec) => ({ ...spec, repetition: 2 })] },
    attempts: [
      {
        // Ignored as in the repository, the plan reaches no diff or transcript, only the result record.
        plant: ({ repo }) => {
          writeFileSync(join(repo, '.gitignore'), '.artifacts/\n');
          mkdirSync(join(repo, '.artifacts/tools/review'), { recursive: true });
          writeFileSync(join(repo, '.artifacts/tools/review/plan.json'), JSON.stringify(plan));
        },
      },
    ],
  });
  const summary = await run();
  assert.equal(summary.stopped, 'key-leak');
  assert.deepEqual(summary.notStarted, [stage.specPaths[1]]);
  assert.equal(summary.trials[0].exported, false);
  assert.deepEqual(
    readdirSync(output).filter((name) => name !== 'ledger.tsv'),
    [],
  );
});

test('a failed identifier mask stops the run and exports nothing', async (t) => {
  const { run, output, stage } = await setup(t, {
    stage: { stage: 'e3', variants: [(spec) => spec, (spec) => ({ ...spec, repetition: 2 })] },
  });
  const summary = await run({ mask: () => ({ exitCode: 1, text: '' }) });
  assert.equal(summary.stopped, 'mask-failed');
  assert.deepEqual(summary.notStarted, [stage.specPaths[1]]);
  assert.equal(summary.trials[0].exported, false);
  assert.deepEqual(
    readdirSync(output).filter((name) => name !== 'ledger.tsv'),
    [],
  );
});

test('the spend guard starts no trial once the ledger reaches 80% of the limit', async (t) => {
  const { run, backend, stage } = await setup(t, {
    stage: { stage: 'e3', variants: [(spec) => spec, (spec) => ({ ...spec, repetition: 2 })] },
    attempts: [{ result: { total_cost_usd: 0.8 } }],
  });
  const summary = await run({ spendLimitUsd: 1 });
  assert.equal(summary.trials.length, 1);
  assert.equal(summary.stopped, 'spend-guard');
  assert.deepEqual(summary.notStarted, [stage.specPaths[1]]);
  assert.equal(kinds(backend).filter((kind) => kind === 'up').length, 1);
});

test('two invalid trials with the same cause stop the run', async (t) => {
  const { run, stage, fake } = await setup(t, {
    stage: {
      stage: 'e3',
      variants: [
        (spec) => spec,
        (spec) => ({ ...spec, repetition: 2 }),
        (spec) => ({ ...spec, repetition: 3 }),
      ],
    },
    preflight: { failures: ['preflight-pnpm'] },
  });
  const summary = await run();
  assert.equal(summary.stopped, 'repeated-invalid:preflight-pnpm');
  assert.equal(summary.trials.length, 2);
  assert.deepEqual(summary.notStarted, [stage.specPaths[2]]);
  assert.equal(fake.calls.length, 0);
});

test('the workflow arm records the review runner plans and review-run call times', async (t) => {
  const plan = { schema: 'evidence-selector-run-plan/v1', mode: 'full', reason: 'default-full' };
  const lines = [
    {
      type: 'assistant',
      message: {
        content: [
          {
            type: 'tool_use',
            id: 'u1',
            name: 'Bash',
            input: { command: 'node scripts/htyc.mjs claude:native review-run --budget-check' },
          },
        ],
      },
    },
    {
      type: 'user',
      message: { content: [{ type: 'tool_result', tool_use_id: 'u1', content: 'ok' }] },
    },
  ];
  const context = await setup(t, { attempts: [{ lines }] });
  const original = context.fake.executor;
  context.backend.executor = async (call) => {
    mkdirSync(join(call.repo, '.artifacts/tools/review'), { recursive: true });
    writeFileSync(join(call.repo, '.artifacts/tools/review/plan.json'), JSON.stringify(plan));
    return original(call);
  };
  const summary = await context.run();
  const result = resultOf(context.output, summary);
  assert.deepEqual(result.reviewRunner.runPlans, [
    { path: '.artifacts/tools/review/plan.json', mode: 'full', reason: 'default-full' },
  ]);
  assert.equal(result.reviewRunner.calls.length, 1);
  assert.equal(typeof result.reviewRunner.calls[0].durationMs, 'number');
});

test('the copy paths given to the container are the runner constants', async (t) => {
  const { run, backend } = await setup(t);
  await run();
  for (const call of backend.calls.filter((entry) => entry.kind === 'exec'))
    assert.ok(call.command.includes(CONTAINER.repo), call.command.join(' '));
});

// Failure paths of the container steps: a reply the runner cannot use gives the step's own reason, and a failed step
// before the executor leaves the executor uncalled.
for (const [name, responses, expected] of [
  [
    'an applied input without a tree',
    { 'apply-inputs': { exitCode: 0, stdout: '{}' } },
    ['invalid', 'input-apply'],
  ],
  [
    'an applied input without a git directory',
    { 'apply-inputs': { exitCode: 0, stdout: '{"tree":"abc"}' } },
    ['invalid', 'input-apply'],
  ],
  [
    'a failed input apply that reports a tree',
    { 'apply-inputs': { exitCode: 1, stdout: '{"tree":"abc"}' } },
    ['invalid', 'input-apply'],
  ],
  [
    'a failed input apply that reports a tree and a git directory',
    { 'apply-inputs': { exitCode: 1, stdout: '{"tree":"abc","gitDir":"/work/eval-git-x"}' } },
    ['invalid', 'input-apply'],
  ],
  [
    'a preflight failure reported with exit 0',
    { preflight: { exitCode: 0, stdout: '{"failures":["preflight-key"]}' } },
    ['invalid', 'preflight-key'],
  ],
  [
    'a preflight exit 1 without failures',
    { preflight: { exitCode: 1, stdout: '{"failures":[]}' } },
    ['invalid', 'preflight-error'],
  ],
  [
    'a preflight report without a failure list',
    { preflight: { exitCode: 0, stdout: '{}' } },
    ['invalid', 'preflight-error'],
  ],
])
  test(`${name} gives ${expected.join('(')}) and no executor call`, async (t) => {
    const { run, backend, fake } = await setup(t);
    backend.responses = responses;
    const summary = await run();
    assert.deepEqual([summary.trials[0].status, summary.trials[0].reason], expected);
    assert.equal(fake.calls.length, 0);
    assert.equal(kinds(backend).at(-1), 'down');
  });

test('a failed collect turns a success into failure(collect-error) without the hidden test', async (t) => {
  const { run, backend, output } = await setup(t);
  backend.responses = { collect: { exitCode: 2, stdout: '{"error":"git diff failed"}' } };
  const summary = await run();
  assert.deepEqual(
    [summary.trials[0].status, summary.trials[0].reason],
    ['failure', 'collect-error'],
  );
  const result = resultOf(output, summary);
  assert.equal(result.detail, 'git diff failed');
  assert.equal(result.hiddenTest, null);
  assert.equal(existsSync(join(trialDirectory(output, summary), 'diff.patch')), false);
});

test('a hidden test past its cap is failure(hidden-test) with the time cap detail', async (t) => {
  const { run, backend, output } = await setup(t);
  backend.responses = {
    'hidden-test': {
      exitCode: 0,
      stdout: JSON.stringify({ exitCode: null, timedOut: true, logBase64: '' }),
    },
  };
  const summary = await run();
  const result = resultOf(output, summary);
  assert.deepEqual(
    [result.status, result.reason, result.detail],
    ['failure', 'hidden-test', 'time cap'],
  );
  const call = backend.calls.find(
    (entry) => entry.kind === 'exec' && entry.command[2] === 'hidden-test',
  );
  assert.equal(JSON.parse(call.stdin).seconds, 600, 'the hidden test cap (README)');
});

// What one trial leaves, with the replies of the container commands in `responses` and the command `backstop` ended by the
// host. Its spec is of the workflow arm and names a project, so every list of the result has a reason to be there.
const SCOPED = { variants: [(spec) => ({ ...spec, scopeProjects: ['x'] })] };
async function oneTrial(t, { responses = {}, backstop, stage = SCOPED, ...options } = {}) {
  const { run, backend, output } = await setup(t, { stage, ...options });
  backend.responses = responses;
  const exec = backend.exec.bind(backend);
  backend.exec = async (call) => {
    if (call.command[2] === backstop) throw new EvalError('backend-error', `${backstop} backstop`);
    return exec(call);
  };
  const summary = await run();
  return {
    summary,
    result: resultOf(output, summary),
    files: readdirSync(trialDirectory(output, summary)),
  };
}
const verdict = ({ status, reason, detail }) => [status, reason, detail];
const lists = ({ binaryFiles, scopeViolations, reviewRunner }) => ({
  binaryFiles,
  scopeViolations,
  runPlans: reviewRunner.runPlans,
  unreadRunPlans: reviewRunner.unreadRunPlans,
});
const UNKNOWN = {
  binaryFiles: null,
  scopeViolations: null,
  runPlans: null,
  unreadRunPlans: null,
};
const LIMITED = { result: { is_error: true, api_error_status: 429, total_cost_usd: 0.1 } };

// Every judgment a trial may have before its files are collected.
const JUDGED = [
  ['a time cap', { timedOut: true }, ['failure', 'cap', 'time cap']],
  ['an executor error', { noResult: true }, ['failure', 'executor-error', 'no result (exit 1)']],
  ['an answer leak', { lines: [REMOTE] }, ['invalid', 'answer-leak', '1 forbidden string(s)']],
  [
    'a transcript out of shape',
    { lines: [initLine()] },
    ['invalid', 'transcript-shape', 'result lines 1, init lines 2'],
  ],
  [
    'another permission mode',
    { init: { permissionMode: 'default' } },
    ['invalid', 'permission-mode-fallback', 'init default'],
  ],
];
const COLLECT_FAILURES = [
  [
    'says why',
    { exitCode: 2, stdout: '{"error":"git add left files out"}' },
    'git add left files out',
  ],
  ['ends without an answer', { exitCode: 1, stdout: '' }, 'collect exit 1'],
];

for (const [name, attempt, expected] of JUDGED)
  test(`a collect that fails after ${name} leaves the verdict, its reason in collectError and no list`, async (t) => {
    for (const [how, reply, why] of COLLECT_FAILURES)
      await t.test(how, async (t) => {
        const { result, files } = await oneTrial(t, {
          attempts: [attempt],
          responses: { collect: reply },
        });
        assert.deepEqual(
          { verdict: verdict(result), collectError: result.collectError, ...lists(result) },
          { verdict: expected, collectError: why, ...UNKNOWN },
        );
        assert.equal(files.includes('diff.patch'), false);
      });
  });

test('a collect that fails after a success gives its reason in detail and collectError, never an empty one', async (t) => {
  for (const [how, reply, why] of [
    ...COLLECT_FAILURES,
    ['says an empty reason', { exitCode: 2, stdout: '{"error":""}' }, 'collect exit 2'],
    ['ends with exit 0 and no answer', { exitCode: 0, stdout: '' }, 'collect exit 0'],
    ['ends without an exit', { exitCode: null, stdout: '' }, 'collect exit none'],
  ])
    await t.test(how, async (t) => {
      const { result } = await oneTrial(t, { responses: { collect: reply } });
      assert.deepEqual(
        { verdict: verdict(result), collectError: result.collectError, ...lists(result) },
        { verdict: ['failure', 'collect-error', why], collectError: why, ...UNKNOWN },
      );
      assert.equal(result.hiddenTest, null);
    });
});

// The trials that end before their files are collected, or in the middle of it.
const UNCOLLECTED = [
  [
    'a collect past its backstop',
    { backstop: 'collect' },
    ['invalid', 'backend-error', 'backend-error: collect backstop'],
  ],
  [
    'a collect past its backstop after a time cap',
    { backstop: 'collect', attempts: [{ timedOut: true }] },
    ['invalid', 'backend-error', 'backend-error: collect backstop'],
  ],
  ['a last 429', { attempts: [LIMITED] }, ['invalid', 'rate-limit', '3 retries']],
  [
    'a failed preflight',
    { preflight: { failures: ['preflight-key'] } },
    ['invalid', 'preflight-key', 'preflight-key'],
  ],
  [
    'a failed input apply',
    { responses: { 'apply-inputs': { exitCode: 2, stdout: '{"error":"git apply failed"}' } } },
    ['invalid', 'input-apply', 'git apply failed'],
  ],
];
for (const [name, options, expected] of UNCOLLECTED)
  test(`the lists of a trial are null, not empty, after ${name}`, async (t) => {
    const { result } = await oneTrial(t, options);
    assert.deepEqual(verdict(result), expected);
    assert.deepEqual(lists(result), UNKNOWN);
  });

test('the lists of a trial that a run check refused are null', async (t) => {
  const { run, output } = await setup(t, { labels: {} });
  const result = resultOf(output, await run());
  assert.equal(result.reason, 'condition-drift');
  assert.deepEqual(
    [result.binaryFiles, result.scopeViolations, result.reviewRunner],
    [null, null, null],
  );
});

test('collectError is null unless the collect command failed', async (t) => {
  for (const [name, options] of [
    ['a success', {}],
    ['a collected trial at the time cap', { attempts: [{ timedOut: true }] }],
    ['a collect that works after a 429', { attempts: [LIMITED, {}] }],
    ...UNCOLLECTED,
  ])
    await t.test(name, async (t) => {
      assert.equal((await oneTrial(t, options)).result.collectError, null);
    });
});

test('a collected trial keeps its lists whatever its verdict, empty ones when nothing was done', async (t) => {
  const violation = [{ path: 'src/total.mjs', project: null }];
  for (const [name, attempt, expected] of [
    ['a success', {}, violation],
    ...JUDGED.map(([judgment, judged]) => [judgment, judged, violation]),
    ['a trial that changed nothing', { solve: false }, []],
  ])
    await t.test(name, async (t) => {
      const { result, files } = await oneTrial(t, { attempts: [attempt] });
      const { binaryFiles, scopeViolations, runPlans } = lists(result);
      assert.deepEqual([binaryFiles, scopeViolations, runPlans], [[], expected, []]);
      assert.equal(files.includes('diff.patch'), true);
    });
});

test('the workflow arm records the places where a run plan could not be read', async (t) => {
  const plant = ({ repo }) => {
    writeFileSync(join(repo, '.gitignore'), '.artifacts/\n');
    mkdirSync(join(repo, '.artifacts'));
    writeFileSync(
      join(repo, '.artifacts/plan.json'),
      '{"schema":"evidence-selector-run-plan/v1","mode":"fu',
    );
  };
  for (const [name, attempt, expected] of [
    ['one cut short', { plant }, ['.artifacts/plan.json']],
    ['none', {}, []],
  ])
    await t.test(name, async (t) => {
      const { result } = await oneTrial(t, { attempts: [attempt] });
      assert.deepEqual(result.reviewRunner.runPlans, []);
      assert.deepEqual(result.reviewRunner.unreadRunPlans, expected);
    });
});

// A hidden test that did not run says nothing about the work, so the trial is invalid and not a failed task.
const hiddenCommand = (...command) => ({
  variants: [(spec) => ({ ...spec, hiddenTest: { ...spec.hiddenTest, command } })],
});
const hiddenReply = (exitCode, answer) => ({
  responses: { 'hidden-test': { exitCode, stdout: answer ? JSON.stringify(answer) : '' } },
});
const ANSWER = { exitCode: null, signal: null, error: null, timedOut: false, logBase64: '' };
for (const [name, options, detail] of [
  [
    'whose command does not exist',
    { stage: hiddenCommand('no-such-command') },
    /^spawn no-such-command ENOENT$/u,
  ],
  [
    'that the container command refuses',
    hiddenReply(2, { error: 'target outside the copy: ../x' }),
    /^target outside the copy: \.\.\/x$/u,
  ],
  ['whose container command gives no answer', hiddenReply(1), /^hidden-test exit 1$/u],
  ['whose container command ends without an exit', hiddenReply(null), /^hidden-test exit none$/u],
  [
    'whose passing answer comes from a failed container command',
    hiddenReply(1, { ...ANSWER, exitCode: 0 }),
    /^hidden-test exit 1$/u,
  ],
  [
    'whose answer has neither an exit, a signal nor the cap',
    hiddenReply(0, ANSWER),
    /^hidden-test exit 0$/u,
  ],
])
  test(`a hidden test ${name} gives invalid(hidden-test-error) with the reason and no log`, async (t) => {
    const { result, files } = await oneTrial(t, options);
    assert.deepEqual([result.status, result.reason], ['invalid', 'hidden-test-error']);
    assert.match(result.detail, detail);
    assert.equal(result.hiddenTest, null);
    assert.equal(files.includes('hidden-test.log'), false);
    assert.equal(files.includes('diff.patch'), true, 'the work was collected before');
  });

test('a hidden test that a signal ends is failure(hidden-test) with the name of the signal', async (t) => {
  const { result, files } = await oneTrial(t, {
    stage: hiddenCommand('sh', '-c', 'echo started; kill -TERM $$'),
  });
  assert.deepEqual(verdict(result), ['failure', 'hidden-test', 'SIGTERM']);
  assert.deepEqual(result.hiddenTest, { exitCode: null, passed: false });
  assert.equal(files.includes('hidden-test.log'), true);
});

test('a hidden test that ran and failed keeps failure(hidden-test) and its log', async (t) => {
  for (const [name, options, detail, exitCode] of [
    ['an exit above 0', { attempts: [{ solve: false }] }, null, 1],
    [
      'the signal of the cap',
      hiddenReply(0, { ...ANSWER, timedOut: true, signal: 'SIGKILL' }),
      'time cap',
      null,
    ],
  ])
    await t.test(name, async (t) => {
      const { result, files } = await oneTrial(t, options);
      assert.deepEqual(verdict(result), ['failure', 'hidden-test', detail]);
      assert.deepEqual(result.hiddenTest, { exitCode, passed: false });
      assert.equal(files.includes('hidden-test.log'), true);
    });
});

test('a spec without a hidden test gives a success without one in the result', async (t) => {
  const { result, files } = await oneTrial(t, {
    stage: { variants: [(spec) => ({ ...spec, hiddenTest: null })] },
  });
  assert.deepEqual(verdict(result), ['success', null, null]);
  assert.equal(result.hiddenTest, null);
  assert.equal(files.includes('hidden-test.log'), false);
});

for (const [name, options, expected] of [
  [
    'cannot run stops the run at the second trial',
    { command: ['no-such-command'] },
    { ran: 2, stopped: 'repeated-invalid:hidden-test-error' },
  ],
  ['fails lets every trial run', { solve: false }, { ran: 3, stopped: null }],
])
  test(`a hidden test that ${name}`, async (t) => {
    const repetitions = [1, 2, 3].map((repetition) => (spec) => ({
      ...spec,
      repetition,
      hiddenTest: { ...spec.hiddenTest, ...(options.command && { command: options.command }) },
    }));
    const { run } = await setup(t, {
      stage: { stage: 'e3', variants: repetitions },
      attempts: [{ solve: options.solve }],
    });
    const summary = await run();
    assert.deepEqual({ ran: summary.trials.length, stopped: summary.stopped }, expected);
  });

// An executor that does not solve the task and leaves a link to /dev/null where the hidden test goes. Written through that
// link the test is empty, and an empty test passes.
const HIDDEN_PLACE = 'hidden-check.mjs';
const linkToNull = ({ repo }) => symlinkSync('/dev/null', join(repo, HIDDEN_PLACE));
const ignoredLinkToNull = ({ repo }) => {
  writeFileSync(join(repo, '.gitignore'), `${HIDDEN_PLACE}\n`);
  linkToNull({ repo });
};
for (const [name, plant, seen] of [
  ['a link', linkToNull, true],
  ['a link that the diff does not show', ignoredLinkToNull, false],
])
  test(`${name} where the hidden test goes gives invalid(hidden-test-error) with the place and no log`, async (t) => {
    const { run, output } = await setup(t, { attempts: [{ solve: false, plant }] });
    const summary = await run();
    const result = resultOf(output, summary);
    assert.deepEqual(verdict(result), [
      'invalid',
      'hidden-test-error',
      `the hidden test cannot be written at ${HIDDEN_PLACE} (${HIDDEN_PLACE} is a link or a special file)`,
    ]);
    assert.equal(result.hiddenTest, null);
    const directory = trialDirectory(output, summary);
    assert.equal(existsSync(join(directory, 'hidden-test.log')), false);
    const diff = readFileSync(join(directory, 'diff.patch'), 'utf8');
    assert.equal(diff.includes('new file mode 120000'), seen);
  });

for (const [name, plant, expected] of [
  [
    'a link where the hidden test goes stops the run at the second trial',
    linkToNull,
    { statuses: ['invalid', 'invalid'], stopped: 'repeated-invalid:hidden-test-error' },
  ],
  [
    'nothing where the hidden test goes lets every trial run',
    undefined,
    { statuses: ['failure', 'failure', 'failure'], stopped: null },
  ],
])
  test(`an unsolved task with ${name}`, async (t) => {
    const { run } = await setup(t, {
      stage: {
        stage: 'e3',
        variants: [1, 2, 3].map((repetition) => (spec) => ({ ...spec, repetition })),
      },
      attempts: [{ solve: false, plant }],
    });
    const summary = await run();
    assert.deepEqual(
      { statuses: summary.trials.map(({ status }) => status), stopped: summary.stopped },
      expected,
    );
  });

test('a failed down -v gives invalid(cleanup-error), stops the run and is not retried', async (t) => {
  const limited = {
    result: { is_error: true, subtype: 'error_during_execution', api_error_status: 429 },
  };
  const { run, backend, stage, sleeps, output } = await setup(t, {
    stage: { stage: 'e3', variants: [(spec) => spec, (spec) => ({ ...spec, repetition: 2 })] },
    attempts: [limited],
  });
  backend.downExit = 1;
  const summary = await run();
  assert.equal(summary.stopped, 'cleanup-error');
  assert.deepEqual(summary.notStarted, [stage.specPaths[1]]);
  assert.equal(summary.trials[0].exported, true);
  const result = resultOf(output, summary);
  assert.deepEqual(
    [result.status, result.reason, result.detail],
    ['invalid', 'cleanup-error', 'compose down -v exit 1'],
  );
  assert.deepEqual(sleeps, []);
  assert.equal(kinds(backend).filter((kind) => kind === 'up').length, 1);
});

test('a reported cost equal to the cap is not over the cap', async (t) => {
  const { run, stage } = await setup(t, { attempts: [{ result: { total_cost_usd: 5 } }] });
  assert.equal(stage.specs[0].caps.costUsd, 5);
  const summary = await run();
  assert.deepEqual([summary.trials[0].status, summary.trials[0].reason], ['success', null]);
});

test('a backend error gives invalid with its code and the project is still taken down', async (t) => {
  const { run, backend, fake } = await setup(t);
  backend.upError = new EvalError('backend-error', 'compose up failed');
  const summary = await run();
  assert.deepEqual(
    [summary.trials[0].status, summary.trials[0].reason],
    ['invalid', 'backend-error'],
  );
  assert.equal(fake.calls.length, 0);
  assert.deepEqual(kinds(backend).slice(-2), ['up', 'down']);
});

test('an error that is not an EvalError is not turned into a trial result', async (t) => {
  const { run, backend } = await setup(t);
  backend.upError = new TypeError('runner bug');
  await assert.rejects(run(), TypeError);
  assert.equal(kinds(backend).at(-1), 'down');
});

const LEDGER_HEADER = 'run_id\ttrial\tspec_sha256\tstatus\treason\tcost_usd\tcost_basis';

test('the ledger starts with its header and records the reported cost basis', async (t) => {
  const { run, output } = await setup(t);
  const summary = await run();
  assert.equal(summary.trials[0].costBasis, 'reported');
  const [header, row, ...rest] = readFileSync(join(output, 'ledger.tsv'), 'utf8').split('\n');
  assert.equal(header, LEDGER_HEADER);
  assert.deepEqual(row.split('\t').slice(3), ['success', '', '0.5', 'reported']);
  assert.deepEqual(rest, ['']);
});

test('a later run on the same output adds to the ledger its spend guard reads', async (t) => {
  const { run, output, backend } = await setup(t);
  await run();
  const summary = await run({ runId: 'r2', spendLimitUsd: 0.6 });
  assert.equal(summary.stopped, 'spend-guard');
  assert.deepEqual(summary.trials, []);
  assert.equal(kinds(backend).filter((kind) => kind === 'up').length, 1);
  assert.equal(readFileSync(join(output, 'ledger.tsv'), 'utf8').split('\n')[0], LEDGER_HEADER);
});

test('a ledger with another header is refused before any trial', async (t) => {
  const { run, output, backend } = await setup(t);
  mkdirSync(output);
  writeFileSync(join(output, 'ledger.tsv'), 'run\tcost\n');
  await assert.rejects(run(), { code: 'ledger' });
  assert.equal(kinds(backend).includes('up'), false);
});

test('mask records count only the spans the mask added', async (t) => {
  const line = {
    type: 'assistant',
    message: { content: [{ type: 'text', text: 'already [masked:example] here' }] },
  };
  const { run, output } = await setup(t, { attempts: [{ lines: [line] }] });
  const summary = await run();
  const { files } = readJson(join(trialDirectory(output, summary), 'mask.json'));
  assert.equal(files.length, 1);
  assert.equal(Object.hasOwn(files[0].maskedSpans, 'example'), false);
  for (const count of Object.values(files[0].maskedSpans)) assert.ok(count > 0);
});

// null among the scope projects stands for the files of no project; without any scope project nothing is checked.
for (const [scopeProjects, expected] of [
  [[], null],
  [['x'], [{ path: 'src/total.mjs', project: null }]],
  [['x', null], []],
])
  test(`scope projects ${JSON.stringify(scopeProjects)} give ${expected?.length ?? 'no list of'} scope violation(s)`, async (t) => {
    const { run, output } = await setup(t, {
      stage: { variants: [(spec) => ({ ...spec, scopeProjects })] },
    });
    const summary = await run();
    assert.equal(summary.trials[0].status, 'success');
    assert.deepEqual(resultOf(output, summary).scopeViolations, expected);
  });

test('scope projects [null] leave a changed file of a project a violation', async (t) => {
  const plant = ({ repo }) => {
    mkdirSync(join(repo, 'apps/web'), { recursive: true });
    writeFileSync(join(repo, 'apps/web/package.json'), '{"name":"web"}\n');
  };
  const { result } = await oneTrial(t, {
    stage: { variants: [(spec) => ({ ...spec, scopeProjects: [null] })] },
    attempts: [{ plant }],
  });
  assert.equal(result.status, 'success');
  assert.deepEqual(result.scopeViolations, [{ path: 'apps/web/package.json', project: 'web' }]);
});

test('an empty scope project name is refused', async (t) => {
  const { result } = await oneTrial(t, {
    stage: { variants: [(spec) => ({ ...spec, scopeProjects: [''] })] },
  });
  assert.equal(result.reason, 'condition-drift');
  assert.match(result.detail, /scopeProjects\[0\]/u);
});

test('trials out of the record run order are refused before any trial', async (t) => {
  const { run, stage, backend } = await setup(t, {
    stage: { stage: 'e3', variants: [(spec) => spec, (spec) => ({ ...spec, repetition: 2 })] },
  });
  const reversed = [...stage.specPaths]
    .reverse()
    .map((specPath) => ({ specPath, imageDigest: IMAGE_DIGEST }));
  await assert.rejects(run({ trials: reversed }), { code: 'run-order' });
  assert.deepEqual(backend.calls, []);
});

// A record without its run order or spec list is not refused as a whole run: each trial's check 1 reports it.
for (const field of ['runOrder', 'specs'])
  test(`a record without ${field} leaves the run order to check 1 of each trial`, async (t) => {
    const { run } = await setup(t, {
      stage: {
        conditions: (record) =>
          Object.fromEntries(Object.entries(record).filter(([key]) => key !== field)),
      },
    });
    const summary = await run();
    assert.deepEqual(
      [summary.trials[0].status, summary.trials[0].reason],
      ['invalid', 'condition-drift'],
    );
  });

test('the same spec under another path is a duplicate trial', async (t) => {
  const { run, stage, backend } = await setup(t);
  const copy = join(stage.stageDir, 'copy.json');
  copyFileSync(stage.specPaths[0], copy);
  await assert.rejects(
    run({
      trials: [stage.specPaths[0], copy].map((specPath) => ({
        specPath,
        imageDigest: IMAGE_DIGEST,
      })),
    }),
    { code: 'trial-duplicate' },
  );
  assert.deepEqual(backend.calls, []);
});

// With an unreadable record the record's own concurrency is not compared, so only the 1-2 rule decides.
test('concurrency is an integer from 1 to 2', async (t) => {
  const { run, root } = await setup(t);
  const conditionsPath = join(root, 'missing.json');
  for (const concurrency of [0, 3, 1.5])
    await assert.rejects(
      run({ conditionsPath, concurrency }),
      { code: 'concurrency' },
      `${concurrency}`,
    );
  const summary = await run({ conditionsPath, concurrency: 2 });
  assert.equal(summary.trials[0].reason, 'condition-drift');
});

test('the spend limit is a number above 0', async (t) => {
  const { run, backend } = await setup(t);
  for (const spendLimitUsd of [0, -1, Number.NaN, '5'])
    await assert.rejects(run({ spendLimitUsd }), { code: 'spend-limit' }, `${spendLimitUsd}`);
  assert.deepEqual(backend.calls, []);
});
