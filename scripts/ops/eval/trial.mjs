// Trial orchestration of the eval runner `run` command. One trial: `run` checks 1 to 4, then per attempt compose up →
// trial inputs → preflight → `claude -p` (answers, caps) → checks (answer leak, collect, hidden test) → `down -v`, with
// 429 backoff between attempts; after the last attempt: output mount entries → key scan → identifier mask → records →
// key scan → export. The backend owns docker (or the test stand-in); this file owns the order and the judgments.
import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { workspaceRoot } from '../../artifacts/workspace-layout.mjs';
import {
  answerPending,
  countDenials,
  exchangeFiles,
  executorCall,
  foreignEntries,
} from './channels.mjs';
import { composeProject } from './compose.mjs';
import { checkTrial } from './conditions.mjs';
import {
  COMPOSE_TOKEN,
  CONSTANT_ENV,
  CONTAINER,
  EXCHANGE_DIRECTORY,
  HIDDEN_TEST_SECONDS,
  IN_CONTAINER,
  MASK_COMMAND,
  MAX_CONCURRENCY,
  RATE_LIMIT_BACKOFF_SECONDS,
  RATE_LIMIT_STATUS,
  SPEND_GUARD_RATIO,
} from './constants.mjs';
import { EvalError, runnerDigest as currentRunnerDigest, sha256, writeJson } from './files.mjs';
import {
  directoryHasKey,
  forbiddenFound,
  readTranscript,
  reviewRunCalls,
  transcriptShape,
  usageOf,
} from './transcript.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '../../..');
const LEDGER = 'ledger.tsv';
const LEDGER_HEADER = 'run_id\ttrial\tspec_sha256\tstatus\treason\tcost_usd\tcost_basis';
const ANSWER_POLL_MS = 100;
const OVER_ATTEMPTS = 'cost cap over attempts';
const NO_COST_REPORT = 'no cost report';

const inContainer = (name, ...args) => [
  'node',
  IN_CONTAINER,
  name,
  '--repo',
  CONTAINER.repo,
  ...args,
];

async function execJson(backend, project, command, env, stdin) {
  const run = await backend.exec({ project, command, env, stdin });
  let value = null;
  try {
    value = JSON.parse(run.stdout);
  } catch {
    value = null;
  }
  return { exitCode: run.exitCode, value };
}

// The repository identifier mask (common:identifier-mask) through its CLI; the transcript stays one JSON object per line.
export function maskText(text, { repoRoot = REPO_ROOT } = {}) {
  const run = spawnSync(process.execPath, MASK_COMMAND, {
    cwd: repoRoot,
    input: text,
    encoding: 'utf8',
    maxBuffer: 1024 * 1024 * 1024,
  });
  return { exitCode: run.status ?? -1, text: run.stdout ?? '' };
}

// Why a container command gave no answer to use: what it said, or how it ended.
const failureOf = (name, { exitCode, value }) =>
  value?.error || `${name} exit ${exitCode ?? 'none'}`;

const spans = (text) => {
  const counts = {};
  for (const [, kind] of text.matchAll(/\[masked:([a-z0-9-]+)\]/gu))
    counts[kind] = (counts[kind] ?? 0) + 1;
  return counts;
};

// The result of a trial that nothing was observed of. A list is null until the files were collected: an empty one says
// that there was nothing (the run plans: only when no place was left unread).
function emptyResult(status, reason, detail, durationMs) {
  return {
    schemaVersion: 1,
    status,
    reason,
    detail,
    hiddenTest: null,
    collectError: null,
    binaryFiles: null,
    scopeViolations: null,
    questions: 0,
    outOfTableQuestions: 0,
    deniedPermissionRequests: 0,
    rateLimitRetries: 0,
    durationMs,
    reviewRunner: null,
  };
}

// One container attempt and its `down -v`, which runs after a thrown error too. A failed `down -v` makes the attempt
// invalid(cleanup-error) and stops the run: the compose project may still be up under the name a retry would reuse.
async function runAttempt(context, options) {
  let attempt;
  let down;
  try {
    attempt = await attemptInCompose(context, options);
  } finally {
    down = await context.backend.down({ project: options.project });
  }
  if (down?.exitCode === 0) return attempt;
  return {
    ...attempt,
    rateLimited: false,
    status: 'invalid',
    reason: 'cleanup-error',
    detail: `compose down -v exit ${down?.exitCode ?? 'none'}`,
    stop: 'cleanup-error',
  };
}

// The attempt inside its compose project. Returns the judgment of the attempt and what it left in `attemptDir`.
async function attemptInCompose(
  context,
  { spec, verified, call, project, imageDigest, attemptDir },
) {
  const { backend, now } = context;
  const mount = join(attemptDir, 'mount');
  const exchange = join(mount, EXCHANGE_DIRECTORY);
  mkdirSync(exchange, { recursive: true });
  chmodSync(mount, 0o777);
  chmodSync(exchange, 0o777);
  const attempt = {
    record: { exitCode: null, timedOut: false, result: null },
    ran: false,
    questions: 0,
    outOfTable: 0,
    denied: 0,
    init: null,
    messages: [],
    collected: null,
    collectError: null,
    hidden: null,
  };
  try {
    await backend.up({
      project,
      image: imageDigest,
      cpus: spec.resources.cpus,
      memLimit: spec.resources.memLimit,
      outputDir: mount,
    });
    const applied = await execJson(
      backend,
      project,
      inContainer('apply-inputs'),
      CONSTANT_ENV,
      JSON.stringify({ inputs: call.inputs }),
    );
    if (applied.exitCode !== 0 || !applied.value?.tree || !applied.value.gitDir)
      return {
        ...attempt,
        status: 'invalid',
        reason: 'input-apply',
        detail: applied.value?.error ?? null,
      };
    const preflight = await execJson(
      backend,
      project,
      inContainer('preflight', '--arm', spec.arm),
      call.env,
    );
    const failures = preflight.value?.failures;
    if (!Array.isArray(failures) || failures.length || preflight.exitCode !== 0)
      return {
        ...attempt,
        status: 'invalid',
        reason: failures?.[0] ?? 'preflight-error',
        detail: Array.isArray(failures) ? failures.join(', ') : null,
      };

    const entries = [];
    let serving = true;
    const answering = (async () => {
      while (serving) {
        const counted = answerPending(exchange, verified.answerTable);
        attempt.questions += counted.questions;
        attempt.outOfTable += counted.outOfTable;
        await delay(ANSWER_POLL_MS);
      }
    })();
    let executed;
    try {
      executed = await backend.runExecutor({
        project,
        args: call.args,
        env: call.env,
        prompt: call.prompt,
        onLine: (line) => entries.push({ line, receivedAt: now() }),
        timeoutMs: spec.caps.timeSeconds * 1000,
      });
    } finally {
      serving = false;
      await answering;
    }
    attempt.ran = true;
    attempt.denied = countDenials(exchange);
    writeFileSync(
      join(attemptDir, 'transcript.jsonl'),
      entries.map(({ line }) => `${line}\n`).join(''),
    );
    const { init, result, messages } = readTranscript(entries);
    const shape = transcriptShape(entries);
    Object.assign(attempt, { init, messages });
    // A result line out of shape is not read, its cost field included: the attempt counts as one without a result.
    attempt.record = {
      exitCode: Number.isInteger(executed.exitCode) ? executed.exitCode : null,
      timedOut: Boolean(executed.timedOut),
      result: shape.ok ? usageOf(result) : null,
    };

    let judged;
    const leaks = forbiddenFound(entries.map(({ line }) => line).join('\n'), spec.forbiddenStrings);
    if (leaks.length)
      judged = {
        status: 'invalid',
        reason: 'answer-leak',
        detail: `${leaks.length} forbidden string(s)`,
      };
    else if (shape.resultLines > 0 && !shape.ok)
      judged = {
        status: 'invalid',
        reason: 'transcript-shape',
        detail: `result lines ${shape.resultLines}, init lines ${shape.initLines}`,
      };
    else if (executed.timedOut) judged = { status: 'failure', reason: 'cap', detail: 'time cap' };
    else if (!result)
      judged = {
        status: 'failure',
        reason: 'executor-error',
        detail: `no result (exit ${executed.exitCode})`,
      };
    else if (result.api_error_status === RATE_LIMIT_STATUS)
      return { ...attempt, rateLimited: true };
    else if (init?.permissionMode !== spec.parent.permissionMode)
      judged = {
        status: 'invalid',
        reason: 'permission-mode-fallback',
        detail: `init ${init?.permissionMode ?? 'missing'}`,
      };
    else if (
      result.subtype === 'error_max_budget_usd' ||
      (typeof result.total_cost_usd === 'number' && result.total_cost_usd > spec.caps.costUsd)
    )
      judged = { status: 'failure', reason: 'cap', detail: 'cost cap' };
    else if (result.is_error)
      judged = {
        status: 'failure',
        reason: 'executor-error',
        detail: String(result.subtype ?? ''),
      };
    else judged = { status: 'success', reason: null, detail: null };

    const collected = await execJson(
      backend,
      project,
      inContainer(
        'collect',
        '--tree',
        applied.value.tree,
        '--git-dir',
        applied.value.gitDir,
        '--plans',
        workspaceRoot('artifacts').path,
      ),
      CONSTANT_ENV,
    );
    if (collected.exitCode === 0 && collected.value) attempt.collected = collected.value;
    else {
      // Kept apart from the judgment: a trial judged before has no lists either, and nothing else would say why.
      attempt.collectError = failureOf('collect', collected);
      if (judged.status === 'success')
        judged = { status: 'failure', reason: 'collect-error', detail: attempt.collectError };
    }

    if (judged.status === 'success' && verified.hiddenTest) {
      const hidden = await execJson(
        backend,
        project,
        inContainer('hidden-test'),
        CONSTANT_ENV,
        JSON.stringify({
          target: verified.hiddenTest.target,
          contentBase64: verified.hiddenTest.content.toString('base64'),
          command: verified.hiddenTest.command,
          seconds: HIDDEN_TEST_SECONDS,
        }),
      );
      const { exitCode = null, signal = null, timedOut, logBase64 = '' } = hidden.value ?? {};
      // A test that ran ended by its exit, by a signal or at the cap. One that did not run says nothing about the work, so
      // it is no failure of the task.
      const ran = hidden.exitCode === 0 && (Number.isInteger(exitCode) || signal || timedOut);
      if (!ran)
        judged = {
          status: 'invalid',
          reason: 'hidden-test-error',
          detail: failureOf('hidden-test', hidden),
        };
      else {
        attempt.hidden = { exitCode, passed: exitCode === 0, log: logBase64 };
        if (exitCode !== 0)
          judged = {
            status: 'failure',
            reason: 'hidden-test',
            detail: timedOut ? 'time cap' : signal,
          };
      }
    }
    return { ...attempt, ...judged };
  } catch (error) {
    if (!(error instanceof EvalError)) throw error;
    return { ...attempt, status: 'invalid', reason: error.code, detail: error.message };
  }
}

// Spend of the attempts: the reported cost, or the cost cap (the `--max-budget-usd` bound) for an attempt that ran
// without reporting one.
function spend(attempts, spec) {
  let costUsd = 0;
  let basis = 'none';
  for (const attempt of attempts) {
    if (!attempt.ran) continue;
    const reported = attempt.record.result?.total_cost_usd;
    if (typeof reported === 'number') {
      costUsd += reported;
      if (basis === 'none') basis = 'reported';
    } else {
      costUsd += spec.caps.costUsd;
      basis = 'cap-bound';
    }
  }
  return { costUsd, basis };
}

async function runTrial(context, { specPath, imageDigest }) {
  const { runId, conditionsPath, key, backend, output, sleep, now, tempRoot, runnerDigest } =
    context;
  const startedAt = now();
  let specBytes = null;
  try {
    specBytes = readFileSync(specPath);
  } catch {
    specBytes = null;
  }
  const trial = sha256(specBytes ?? Buffer.from(resolve(specPath))).slice(0, 12);
  const directory = `${runId}-${trial}`;
  const outcome = {
    trial,
    specFile: specPath,
    specSha256: specBytes ? sha256(specBytes) : '',
    directory,
    costUsd: 0,
    costBasis: 'none',
    exported: false,
    stop: null,
  };

  const checked = checkTrial({
    specPath,
    conditionsPath,
    imageDigest,
    inspectImage: (digest) => backend.inspectImage(digest),
    runnerDigest,
  });
  if (!checked.ok) {
    mkdirSync(join(output, directory));
    writeJson(
      join(output, directory, 'result.json'),
      'result',
      emptyResult('invalid', 'condition-drift', checked.detail, now() - startedAt),
    );
    return { ...outcome, status: 'invalid', reason: 'condition-drift', exported: true };
  }

  const { spec, verified } = checked;
  const project = composeProject(runId, trial);
  const call = executorCall(spec, verified, key);
  const staging = mkdtempSync(join(tempRoot, 'eval-trial-'));
  try {
    const attempts = [];
    let final;
    for (;;) {
      const attemptDir = join(staging, `attempt-${attempts.length + 1}`);
      mkdirSync(attemptDir);
      const attempt = await runAttempt(context, {
        spec,
        verified,
        call,
        project,
        imageDigest,
        attemptDir,
      });
      attempts.push({ ...attempt, attemptDir });
      if (!attempt.rateLimited) {
        final = attempt;
        break;
      }
      // The cost cap is the trial's: the attempts so far count together (an attempt without a reported cost as the
      // cap), so no retry starts once they reach it. A 429 that reached it without reporting a cost spent an unknown
      // amount, so the trial is invalid rather than a failure at the cap.
      if (spend(attempts, spec).costUsd >= spec.caps.costUsd) {
        final =
          typeof attempt.record.result?.total_cost_usd === 'number'
            ? { ...attempt, status: 'failure', reason: 'cap', detail: OVER_ATTEMPTS }
            : { ...attempt, status: 'invalid', reason: 'rate-limit', detail: NO_COST_REPORT };
        break;
      }
      const retries = attempts.length - 1;
      if (retries === RATE_LIMIT_BACKOFF_SECONDS.length) {
        final = {
          ...attempt,
          status: 'invalid',
          reason: 'rate-limit',
          detail: `${retries} retries`,
        };
        break;
      }
      await sleep(RATE_LIMIT_BACKOFF_SECONDS[retries] * 1000);
    }
    // A link or special file the container left in the output mount is tampering with the one host path it shares.
    const foreign = attempts.reduce(
      (sum, attempt) => sum + foreignEntries(join(attempt.attemptDir, 'mount')),
      0,
    );
    if (foreign)
      final = {
        ...final,
        status: 'invalid',
        reason: 'output-entry',
        detail: `${foreign} link or special file(s) in the output mount`,
      };
    const { costUsd, basis } = spend(attempts, spec);
    if (final.status !== 'invalid' && costUsd > spec.caps.costUsd)
      final = { ...final, status: 'failure', reason: 'cap', detail: OVER_ATTEMPTS };
    Object.assign(outcome, {
      costUsd,
      costBasis: basis,
      status: final.status,
      reason: final.reason,
      stop: final.stop ?? null,
    });

    // Everything that may leave the trial goes to `export/` first; nothing leaves before the key scans pass. The
    // final attempt sits at the top of the export and each 429-retried one under retried/<n>/. Of the output mount only
    // the regular question, answer and denial files of the exchange directory are exported.
    const exportDir = join(staging, 'export');
    mkdirSync(exportDir);
    const placeOf = (index) =>
      index === attempts.length - 1 ? '' : join('retried', String(index + 1));
    const textFiles = [];
    attempts.forEach((attempt, index) => {
      const target = join(exportDir, placeOf(index));
      const exchangeTarget = join(target, 'mount', EXCHANGE_DIRECTORY);
      mkdirSync(exchangeTarget, { recursive: true });
      for (const { name, content } of exchangeFiles(
        join(attempt.attemptDir, 'mount', EXCHANGE_DIRECTORY),
      )) {
        writeFileSync(join(exchangeTarget, name), content);
        textFiles.push(join(placeOf(index), 'mount', EXCHANGE_DIRECTORY, name));
      }
      if (existsSync(join(attempt.attemptDir, 'transcript.jsonl'))) {
        cpSync(join(attempt.attemptDir, 'transcript.jsonl'), join(target, 'transcript.jsonl'));
        textFiles.push(join(placeOf(index), 'transcript.jsonl'));
      }
    });
    if (final.collected)
      writeFileSync(
        join(exportDir, 'diff.patch'),
        Buffer.from(final.collected.diffBase64, 'base64'),
      );
    if (final.hidden)
      writeFileSync(join(exportDir, 'hidden-test.log'), Buffer.from(final.hidden.log, 'base64'));
    if (directoryHasKey(exportDir, key))
      return { ...outcome, status: 'invalid', reason: 'key-leak', stop: 'key-leak' };

    // The identifier mask runs over the transcripts and the exchange files, which repeat the question text.
    const masked = [];
    for (const relativePath of textFiles.toSorted()) {
      const path = join(exportDir, relativePath);
      const input = readFileSync(path, 'utf8');
      const result = context.mask(input);
      masked.push({
        path: relativePath,
        exitCode: result.exitCode,
        inputSha256: sha256(input),
        outputSha256: sha256(result.text),
        maskedSpans: Object.fromEntries(
          Object.entries(spans(result.text))
            .map(([kind, count]) => [kind, count - (spans(input)[kind] ?? 0)])
            .filter(([, count]) => count > 0),
        ),
      });
      if (result.exitCode !== 0)
        return { ...outcome, status: final.status, reason: final.reason, stop: 'mask-failed' };
      writeFileSync(path, result.text);
    }

    const endedAt = now();
    writeJson(join(exportDir, 'manifest.json'), 'manifest', {
      schemaVersion: 1,
      runId,
      trial,
      composeProject: project,
      specFile: basename(specPath),
      specSha256: checked.specSha256,
      conditionsSha256: checked.conditionsSha256,
      spec,
      imageDigest,
      imageLabels: checked.imageLabels,
      platform: spec.platform,
      resources: spec.resources,
      allowedTools: Array.isArray(final.init?.tools) ? final.init.tools : null,
      observedModel: typeof final.init?.model === 'string' ? final.init.model : null,
      observedPermissionMode:
        typeof final.init?.permissionMode === 'string' ? final.init.permissionMode : null,
      executorArgs: call.args,
      executorEnvNames: Object.keys(call.env).sort(),
      startedAt: new Date(startedAt).toISOString(),
      endedAt: new Date(endedAt).toISOString(),
    });
    const scope = spec.scopeProjects;
    writeJson(join(exportDir, 'result.json'), 'result', {
      ...emptyResult(final.status, final.reason, final.detail ?? null, endedAt - startedAt),
      hiddenTest: final.hidden
        ? { exitCode: final.hidden.exitCode, passed: final.hidden.passed }
        : null,
      collectError: final.collectError,
      binaryFiles: final.collected?.binaryFiles ?? null,
      scopeViolations:
        scope.length && final.collected
          ? final.collected.changedFiles.filter((file) => !scope.includes(file.project))
          : null,
      questions: final.questions,
      outOfTableQuestions: final.outOfTable,
      deniedPermissionRequests: final.denied,
      rateLimitRetries: attempts.length - 1,
      reviewRunner:
        spec.arm === 'workflow'
          ? {
              runPlans: final.collected?.runPlans ?? null,
              unreadRunPlans: final.collected?.unreadRunPlans ?? null,
              calls: reviewRunCalls(final.messages),
            }
          : null,
    });
    writeJson(join(exportDir, 'usage.json'), 'usage', {
      schemaVersion: 1,
      attempts: attempts.map((attempt) => attempt.record),
    });
    writeJson(join(exportDir, 'mask.json'), 'mask', {
      schemaVersion: 1,
      tool: 'common:identifier-mask',
      files: masked,
    });
    // The records carry container-made strings too (run plan fields, error text), so the scan runs again over the whole
    // export just before it leaves.
    if (directoryHasKey(exportDir, key))
      return { ...outcome, status: 'invalid', reason: 'key-leak', stop: 'key-leak' };
    cpSync(exportDir, join(output, directory), {
      recursive: true,
      errorOnExist: true,
      force: false,
    });
    return { ...outcome, exported: true };
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

function ledgerTotal(path) {
  if (!existsSync(path)) return 0;
  const [header, ...rows] = readFileSync(path, 'utf8').split('\n').filter(Boolean);
  if (header !== LEDGER_HEADER)
    throw new EvalError('ledger', `${LEDGER} under --output has another header`);
  return rows.reduce((sum, row) => sum + Number(row.split('\t')[5]), 0);
}

function appendLedger(path, runId, outcome) {
  if (!existsSync(path)) writeFileSync(path, `${LEDGER_HEADER}\n`);
  const row = [
    runId,
    outcome.trial,
    outcome.specSha256,
    outcome.status,
    outcome.reason ?? '',
    String(outcome.costUsd),
    outcome.costBasis,
  ];
  appendFileSync(path, `${row.join('\t')}\n`);
}

const specKey = (specPath) => {
  try {
    return sha256(readFileSync(specPath));
  } catch {
    return resolve(specPath);
  }
};

// A trial's place in the record's run order is the place of the record entry with its spec sha256.
function checkRunOrder(conditionsPath, trials, concurrency) {
  let conditions;
  try {
    conditions = JSON.parse(readFileSync(conditionsPath, 'utf8'));
  } catch {
    return; // An unreadable record is each trial's check 1.
  }
  if (Number.isInteger(conditions?.concurrency) && conditions.concurrency !== concurrency)
    throw new EvalError(
      'concurrency',
      `--concurrency ${concurrency} differs from the record's ${conditions.concurrency}`,
    );
  if (!Array.isArray(conditions?.runOrder) || !Array.isArray(conditions.specs)) return;
  const positions = trials
    .map(({ specPath }) => {
      const key = specKey(specPath);
      const entry = conditions.specs.find((listed) => listed?.sha256 === key);
      return conditions.runOrder.indexOf(entry?.file);
    })
    .filter((position) => position >= 0);
  const ordered = positions.toSorted((a, b) => a - b);
  if (positions.some((position, index) => position !== ordered[index]))
    throw new EvalError('run-order', 'the trials do not follow the run order of the record');
}

// Runs the trials (1 or 2 at a time) under the spend guard. Returns { runId, trials, stopped, notStarted }.
export async function runTrials({
  runId,
  conditionsPath,
  trials,
  concurrency = 1,
  spendLimitUsd,
  key,
  backend,
  output,
  sleep = (ms) => delay(ms),
  now = Date.now,
  tempRoot = tmpdir(),
  runnerDigest = currentRunnerDigest(),
  mask = maskText,
}) {
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > MAX_CONCURRENCY)
    throw new EvalError('concurrency', `--concurrency must be 1 to ${MAX_CONCURRENCY}`);
  if (!COMPOSE_TOKEN.test(runId)) throw new EvalError('run-id', 'run id must be 1-24 of [a-z0-9]');
  if (!(typeof spendLimitUsd === 'number' && spendLimitUsd > 0))
    throw new EvalError('spend-limit', '--spend-limit-usd must be above 0');
  if (typeof key !== 'string') throw new EvalError('env-file-shape', 'no key from the env file');
  // The same spec content under two paths is the same trial (one output directory), so it counts twice too.
  const keys = trials.map(({ specPath }) => specKey(specPath));
  if (new Set(keys).size !== keys.length)
    throw new EvalError('trial-duplicate', 'a spec is given twice');
  checkRunOrder(conditionsPath, trials, concurrency);
  mkdirSync(output, { recursive: true });
  if (readdirSync(output).some((name) => name.startsWith(`${runId}-`)))
    throw new EvalError('run-id-used', `--output already holds trials of run ${runId}`);

  const context = {
    runId,
    conditionsPath,
    key,
    backend,
    output,
    sleep,
    now,
    tempRoot,
    runnerDigest,
    mask,
  };
  const ledgerPath = join(output, LEDGER);
  let spent = ledgerTotal(ledgerPath);
  const queue = [...trials];
  const outcomes = [];
  const causes = new Map();
  let stopped = null;
  const worker = async () => {
    while (queue.length && !stopped) {
      if (spent >= SPEND_GUARD_RATIO * spendLimitUsd) {
        stopped = 'spend-guard';
        break;
      }
      const outcome = await runTrial(context, queue.shift());
      outcomes.push(outcome);
      spent += outcome.costUsd;
      appendLedger(ledgerPath, runId, outcome);
      if (outcome.stop) stopped ??= outcome.stop;
      if (outcome.status === 'invalid') {
        const count = (causes.get(outcome.reason) ?? 0) + 1;
        causes.set(outcome.reason, count);
        if (count >= 2) stopped ??= `repeated-invalid:${outcome.reason}`;
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return {
    runId,
    trials: outcomes.map(({ stop: _stop, ...outcome }) => outcome),
    stopped,
    notStarted: queue.map(({ specPath }) => specPath),
  };
}
