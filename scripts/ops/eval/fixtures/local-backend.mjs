// Test support for the eval runner: the synthetic task stage (base repository, trial spec, condition record) and a
// local backend that stands in for the container. The backend runs the runner's in-container commands on a local clone
// (container paths mapped to temporary directories) and hands the `claude -p` call to a fake executor. No docker and
// no API. Not a runner file: fixtures/ is outside the runner digest.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { askThroughExchange } from '../container/answer-server.mjs';
import { inContainer } from '../container/in-container.mjs';
import { CONTAINER, EXCHANGE_DIRECTORY, LABELS, QUESTION_TOOL } from '../constants.mjs';
import { canonicalJson, runnerDigest, sha256 } from '../files.mjs';

export const FIXTURE = resolve(import.meta.dirname, 'synthetic-task');
export const IMAGE_DIGEST = `sha256:${'a'.repeat(64)}`;
export const TEST_KEY = 'test-key-value-not-a-secret-0123456789';
export const REMOTE = 'https://example.invalid/synthetic.git';

const gitEnvironment = {
  ...process.env,
  GIT_AUTHOR_NAME: 'eval',
  GIT_AUTHOR_EMAIL: 'eval@example.invalid',
  GIT_COMMITTER_NAME: 'eval',
  GIT_COMMITTER_EMAIL: 'eval@example.invalid',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null',
};
export const git = (cwd, ...args) =>
  execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], {
    cwd,
    encoding: 'utf8',
    env: gitEnvironment,
  }).trim();

// The Node pin of a base: `.node-version` and the `ARG NODE_IMAGE=` line of the app Dockerfile. Written when the base
// is made, so fixtures/ tracks no Dockerfile with an image reference.
export const NODE_VERSION = '26.14.0';
export const NODE_PIN = `node:${NODE_VERSION}-trixie-slim@sha256:${'c'.repeat(64)}`;
export const pinDockerfile = (...values) =>
  `${values.map((value) => `ARG NODE_IMAGE=${value}\n`).join('')}FROM \${NODE_IMAGE}\n`;
const BASE_FILES = {
  '.node-version': `${NODE_VERSION}\n`,
  'apps/api/docker/Dockerfile': pinDockerfile(NODE_PIN),
};

// A checkout whose `main` has the base commit and, after it, the task's merge commit (the reference solution) and a
// second branch and a remote, so a copy that keeps history would see them. `files` adds files to the base, a link for
// `{ link: <target> }`, or, with null, leaves a default one out.
export function createBaseRepository(root, { files = {} } = {}) {
  const checkout = join(root, 'checkout');
  cpSync(join(FIXTURE, 'repo'), checkout, { recursive: true });
  for (const [path, content] of Object.entries({ ...BASE_FILES, ...files })) {
    if (content === null) continue;
    mkdirSync(dirname(join(checkout, path)), { recursive: true });
    if (typeof content === 'object') symlinkSync(content.link, join(checkout, path));
    else writeFileSync(join(checkout, path), content);
  }
  git(checkout, 'init', '--quiet', '--initial-branch', 'main');
  git(checkout, 'add', '-A');
  git(checkout, 'commit', '--quiet', '-m', 'base');
  const baseSha = git(checkout, 'rev-parse', 'HEAD');
  git(checkout, 'apply', join(FIXTURE, 'solution.diff'));
  git(checkout, 'commit', '--quiet', '-am', 'merge: total sums every value');
  const mergeSha = git(checkout, 'rev-parse', 'HEAD');
  git(checkout, 'branch', 'side', mergeSha);
  git(checkout, 'remote', 'add', 'origin', REMOTE);
  return { checkout, baseSha, mergeSha };
}

const fileRef = (stageDir, path) => ({
  path,
  sha256: sha256(readFileSync(join(stageDir, path))),
});

export function baseSpec(stageDir, { baseSha, mergeSha }) {
  return {
    schemaVersion: 1,
    taskId: 'synthetic-total',
    arm: 'workflow',
    repetition: 1,
    baseSha,
    buildInput: {
      runnerDigest: runnerDigest(),
      claudeCodeVersion: '2.1.337',
      installCommand: 'pnpm install --frozen-lockfile',
    },
    platform: 'linux/arm64',
    resources: { cpus: 2, memLimit: '4g' },
    caps: { timeSeconds: 600, costUsd: 5 },
    parent: { model: 'claude-opus-5-5', effort: 'high', permissionMode: 'auto' },
    instruction: fileRef(stageDir, 'instruction.md'),
    criteria: [],
    compositionFlags: [],
    armDiff: fileRef(stageDir, 'arm.diff'),
    answerTable: fileRef(stageDir, 'answer-table.json'),
    forbiddenStrings: [REMOTE, mergeSha],
    hiddenTest: {
      ...fileRef(stageDir, 'hidden-check.mjs'),
      mergeSha,
      target: 'hidden-check.mjs',
      command: ['node', 'hidden-check.mjs'],
    },
    scopeProjects: [],
    trialInputs: [
      { ...fileRef(stageDir, 'arm.diff'), kind: 'apply', target: null },
      { ...fileRef(stageDir, 'subject.txt'), kind: 'copy', target: 'inputs/subject.txt' },
    ],
  };
}

const writeJson = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

// A stage directory with the fixture's input files, one spec per variant (each variant edits a copy of the base spec)
// and the condition record over them. `conditions` edits the record before it is written.
export function createStage(
  root,
  repository,
  { stage = 'e1', variants = [(spec) => spec], conditions = (record) => record } = {},
) {
  const stageDir = join(root, 'stage');
  mkdirSync(stageDir, { recursive: true });
  for (const name of [
    'instruction.md',
    'arm.diff',
    'answer-table.json',
    'hidden-check.mjs',
    'subject.txt',
  ])
    cpSync(join(FIXTURE, name), join(stageDir, name));
  const specs = variants.map((variant) => variant(structuredClone(baseSpec(stageDir, repository))));
  const specPaths = specs.map((spec, index) => {
    const path = join(stageDir, `spec-${index + 1}.json`);
    writeJson(path, spec);
    return path;
  });
  const first = specs[0];
  const record = conditions({
    schemaVersion: 1,
    stage,
    specs: specPaths.map((path, index) => ({
      file: `spec-${index + 1}.json`,
      sha256: sha256(readFileSync(path)),
    })),
    stageValues: {
      buildInput: first.buildInput,
      platform: first.platform,
      resources: first.resources,
      parent: first.parent,
    },
    imageDigests: { [repository.baseSha]: IMAGE_DIGEST },
    concurrency: 1,
    runOrder: specPaths.map((_path, index) => `spec-${index + 1}.json`),
    armRuleSha256: null,
    reviewTemplateSha256: null,
    codex: null,
  });
  const conditionsPath = join(stageDir, 'conditions.json');
  writeJson(conditionsPath, record);
  return { stageDir, specs, specPaths, conditionsPath };
}

export const imageLabels = (spec) => ({
  [LABELS.baseSha]: spec.baseSha,
  [LABELS.buildInput]: canonicalJson(spec.buildInput),
});

// Stream JSON lines of one `claude -p` run.
export const initLine = (overrides = {}) => ({
  type: 'system',
  subtype: 'init',
  tools: ['AskUserQuestion', 'Bash', 'Edit', 'Read', `mcp__eval__answer`],
  model: 'claude-opus-5-5',
  permissionMode: 'auto',
  session_id: 'session-1',
  ...overrides,
});
export const resultLine = (overrides = {}) => ({
  type: 'result',
  subtype: 'success',
  is_error: false,
  duration_ms: 1200,
  duration_api_ms: 900,
  num_turns: 3,
  total_cost_usd: 0.5,
  usage: { input_tokens: 100, output_tokens: 20 },
  modelUsage: { 'claude-opus-5-5': { costUSD: 0.5 } },
  session_id: 'session-1',
  ...overrides,
});

// A fake executor. Each attempt takes the next entry of `attempts` (the last one repeats): it may ask questions
// through the answer exchange, solve the task, and emit lines; `timedOut` ends it as the runner's time cap would,
// `noResult` ends it with exit 1 before the result line, and `after` lines follow the result line.
export function fakeExecutor({ attempts = [{}] } = {}) {
  const calls = [];
  const executor = async ({ repo, out, args, env, prompt, onLine }) => {
    const plan = attempts[Math.min(calls.length, attempts.length - 1)];
    const call = { args, env, prompt, answers: [] };
    calls.push(call);
    onLine(JSON.stringify(initLine(plan.init)));
    // What a container process may leave in its writable paths (links, FIFOs, files) before it asks.
    await plan.plant?.({ repo, out });
    for (const questions of plan.ask ?? []) {
      const answer = await askThroughExchange(join(out, EXCHANGE_DIRECTORY), {
        tool_name: QUESTION_TOOL,
        input: { questions },
      });
      call.answers.push(answer);
    }
    if (plan.solve !== false)
      writeFileSync(
        join(repo, 'src/total.mjs'),
        readFileSync(join(FIXTURE, 'repo/src/total.mjs'), 'utf8').replace(
          'values.slice(1).reduce',
          'values.reduce',
        ),
      );
    for (const line of plan.lines ?? [])
      onLine(typeof line === 'string' ? line : JSON.stringify(line));
    if (plan.timedOut) return { exitCode: null, timedOut: true };
    if (plan.noResult) return { exitCode: 1, timedOut: false };
    onLine(JSON.stringify(resultLine(plan.result)));
    for (const line of plan.after ?? [])
      onLine(typeof line === 'string' ? line : JSON.stringify(line));
    return { exitCode: 0, timedOut: false };
  };
  return { executor, calls };
}

// The container stand-in. `preflight` is the in-container preflight result to report (the real checks need the image's
// Node, pnpm and repository; their rules have their own test). `responses` replaces the reply of an in-container
// command by name ({ exitCode, stdout }), `upError` is thrown by `up` and `downExit` is the exit `down` reports, for the
// runner's failure paths.
export class LocalBackend {
  constructor({
    root,
    repository,
    labels,
    executor,
    preflight = { failures: [] },
    responses = {},
    upError = null,
    downExit = 0,
  }) {
    Object.assign(this, {
      root,
      repository,
      labels,
      executor,
      preflight,
      responses,
      upError,
      downExit,
    });
    this.calls = [];
    this.containers = 0;
  }

  inspectImage(digest) {
    this.calls.push({ kind: 'inspect', digest });
    return digest === IMAGE_DIGEST ? { labels: this.labels } : null;
  }

  async up({ project, image, cpus, memLimit, outputDir }) {
    this.calls.push({ kind: 'up', project, image, cpus, memLimit, outputDir });
    if (this.upError) throw this.upError;
    this.containers += 1;
    const repo = join(this.root, `container-${this.containers}`, 'repo');
    git(this.root, 'clone', '--quiet', '--no-hardlinks', this.repository.checkout, repo);
    git(repo, 'checkout', '--quiet', '-B', 'eval-base', this.repository.baseSha);
    this.current = { repo, out: outputDir };
  }

  #local(value) {
    return value
      .replace(CONTAINER.repo, this.current.repo)
      .replace(CONTAINER.out, this.current.out);
  }

  async exec({ project, command, env, stdin }) {
    this.calls.push({ kind: 'exec', project, command, env, stdin });
    const [, script, name, ...rest] = command;
    if (script !== `${CONTAINER.runner}/container/in-container.mjs`)
      throw new Error(`unexpected command ${command.join(' ')}`);
    if (Object.hasOwn(this.responses, name)) return this.responses[name];
    if (name === 'preflight')
      return {
        exitCode: this.preflight.failures.length ? 1 : 0,
        stdout: JSON.stringify(this.preflight),
      };
    return inContainer(
      name,
      rest.map((value) => this.#local(value)),
      // A container process sees the image env plus the variables the runner passes.
      { stdin, env: { ...process.env, ...env } },
    );
  }

  async runExecutor({ project, args, env, prompt, onLine, timeoutMs }) {
    this.calls.push({ kind: 'executor', project, args, env, prompt, timeoutMs });
    return this.executor({ ...this.current, args, env, prompt, onLine });
  }

  async down({ project }) {
    this.calls.push({ kind: 'down', project });
    return { exitCode: this.downExit, detail: this.downExit === 0 ? null : 'down failed' };
  }
}
