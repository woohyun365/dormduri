#!/usr/bin/env node
// Eval runner of the orchestration evaluation harness. Two commands:
//
//   node scripts/ops/eval/eval-runner.mjs build --base <sha> --claude-version <x.y.z>
//        [--install-command <command>] [--checkout <path>] --output <dir>
//     Copies the checkout at the base commit (no later commit, no remote), builds the trial image with the runner
//     files on the Node image the copy's app Dockerfile pins and writes build-<base>-<image>.json (image digest, labels
//     and that pin) under --output.
//
//   node scripts/ops/eval/eval-runner.mjs run --conditions <conditions.json>
//        --spec <spec.json> --image <sha256:digest> [--spec ... --image ...]
//        --run-id <id> --env-file <file> --spend-limit-usd <usd> --output <dir> [--concurrency 1|2]
//     Runs each trial spec on its image after `run` checks 1 to 4 and writes, per trial, <run-id>-<trial>/ with
//     manifest.json, result.json, usage.json, mask.json, the masked transcript and the diff, and one ledger.tsv line.
//
// --output has no default: outside the repository, under an ignored workspace root, or below the work/ directory of a
// plan unit. The env file holds one line ANTHROPIC_API_KEY=<value>, lies outside the checkout and has mode 600; its
// value is never printed. Prints one JSON object on stdout. Exit 0 = done, 1 = the run stopped (key leak, mask failure,
// spend guard, repeated invalid) or a build failed, 2 = refused input (JSON on stderr).
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { COMPOSE_TOKEN, LABELS, MAX_CONCURRENCY } from './constants.mjs';
import { dockerBackend, dockerCommands } from './docker-backend.mjs';
import { readEnvFile, resolveOutput } from './environment.mjs';
import {
  canonicalJson,
  EvalError,
  RUNNER_DIRECTORY,
  runnerDigest,
  runnerFiles,
  writeJson,
} from './files.mjs';
import { prepareRepositoryCopy, readNodePin } from './repo-copy.mjs';
import { runTrials } from './trial.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '../../..');
const PLATFORM = 'linux/arm64';
const DEFAULT_INSTALL = 'pnpm install --frozen-lockfile';
const OPTIONS = {
  build: ['base', 'claude-version', 'install-command', 'checkout', 'output'],
  run: [
    'conditions',
    'spec',
    'image',
    'run-id',
    'env-file',
    'spend-limit-usd',
    'output',
    'concurrency',
  ],
};
const REPEATED = new Set(['spec', 'image']);

export function parseRunnerArgs(argv) {
  const [command, ...rest] = argv;
  if (!Object.hasOwn(OPTIONS, command))
    throw new EvalError('command', 'the command is build or run');
  const values = {};
  for (let index = 0; index < rest.length; index += 2) {
    const name = /^--([a-z-]+)$/u.exec(rest[index] ?? '')?.[1];
    if (!name || !OPTIONS[command].includes(name))
      throw new EvalError('unknown-option', `unknown option ${rest[index]}`);
    const value = rest[index + 1];
    if (value === undefined || value.startsWith('--'))
      throw new EvalError('missing-value', `--${name} needs a value`);
    if (REPEATED.has(name)) (values[name] ??= []).push(value);
    else if (Object.hasOwn(values, name))
      throw new EvalError('unknown-option', `--${name} is given twice`);
    else values[name] = value;
  }
  if (!values.output) throw new EvalError('output-required', '--output is required');
  const required = (name) => {
    if (!values[name]) throw new EvalError('missing-option', `--${name} is required`);
    return values[name];
  };

  if (command === 'build') {
    const baseSha = required('base');
    if (!/^[0-9a-f]{40}$/u.test(baseSha))
      throw new EvalError('base-sha', '--base is a 40-hex commit');
    const claudeCodeVersion = required('claude-version');
    if (!/^[0-9]+\.[0-9]+\.[0-9]+$/u.test(claudeCodeVersion))
      throw new EvalError('claude-version', '--claude-version is x.y.z');
    return {
      command,
      baseSha,
      claudeCodeVersion,
      installCommand: values['install-command'] ?? DEFAULT_INSTALL,
      checkout: values.checkout,
      output: values.output,
    };
  }

  const concurrency = Number(values.concurrency ?? '1');
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > MAX_CONCURRENCY)
    throw new EvalError('concurrency', `--concurrency is 1 to ${MAX_CONCURRENCY}`);
  const specs = values.spec ?? [];
  const images = values.image ?? [];
  if (specs.length === 0 || specs.length !== images.length)
    throw new EvalError('trial-pairs', 'give one --image after each --spec');
  if (images.some((image) => !/^sha256:[0-9a-f]{64}$/u.test(image)))
    throw new EvalError('image-digest', '--image is sha256:<64 hex>');
  const runId = required('run-id');
  if (!COMPOSE_TOKEN.test(runId)) throw new EvalError('run-id', '--run-id is 1-24 of [a-z0-9]');
  const spendLimitUsd = Number(required('spend-limit-usd'));
  if (!Number.isFinite(spendLimitUsd) || spendLimitUsd <= 0)
    throw new EvalError('spend-limit', '--spend-limit-usd is above 0');
  return {
    command,
    conditions: required('conditions'),
    trials: specs.map((specPath, index) => ({ specPath, imageDigest: images[index] })),
    runId,
    envFile: required('env-file'),
    spendLimitUsd,
    output: values.output,
    concurrency,
  };
}

// Builds the trial image of one base commit; the temporary copy is removed afterwards.
export function buildImage({
  checkout,
  baseSha,
  claudeCodeVersion,
  installCommand,
  output,
  docker = 'docker',
}) {
  const context = mkdtempSync(join(tmpdir(), 'eval-build-'));
  try {
    prepareRepositoryCopy({ checkout, baseSha, destination: join(context, 'repo') });
    // The base's own Node pin, so a base from before a Node update builds on the Node its .node-version names.
    const nodeImage = readNodePin(join(context, 'repo'));
    for (const file of runnerFiles()) {
      mkdirSync(dirname(join(context, 'runner', file)), { recursive: true });
      cpSync(join(RUNNER_DIRECTORY, file), join(context, 'runner', file));
    }
    const buildInput = { runnerDigest: runnerDigest(), claudeCodeVersion, installCommand };
    const labels = {
      [LABELS.baseSha]: baseSha,
      [LABELS.buildInput]: canonicalJson(buildInput),
      [LABELS.nodeImage]: nodeImage.value,
    };
    const iidfile = join(context, 'image-id');
    const built = spawnSync(
      docker,
      dockerCommands.build({
        context,
        dockerfile: join(context, 'runner', 'Dockerfile'),
        platform: PLATFORM,
        buildArgs: {
          NODE_IMAGE: nodeImage.value,
          CLAUDE_CODE_VERSION: claudeCodeVersion,
          INSTALL_COMMAND: installCommand,
        },
        labels,
        iidfile,
      }),
      { stdio: ['ignore', 2, 2] },
    );
    if (built.status !== 0)
      throw new EvalError('docker-build', `docker build exit ${built.status}`);
    const imageDigest = readFileSync(iidfile, 'utf8').trim();
    const record = {
      schemaVersion: 1,
      imageDigest,
      baseSha,
      buildInput,
      nodeImage,
      platform: PLATFORM,
      labels,
      builtAt: new Date().toISOString(),
    };
    mkdirSync(output, { recursive: true });
    const path = join(output, `build-${baseSha.slice(0, 12)}-${imageDigest.slice(7, 19)}.json`);
    writeJson(path, 'build', record);
    return { ...record, path };
  } finally {
    rmSync(context, { recursive: true, force: true });
  }
}

async function main(argv) {
  try {
    const options = parseRunnerArgs(argv);
    const output = resolveOutput(options.output, { repoRoot: REPO_ROOT });
    if (options.command === 'build') {
      const record = buildImage({
        ...options,
        checkout: resolve(options.checkout ?? REPO_ROOT),
        output,
      });
      process.stdout.write(`${JSON.stringify({ status: 'built', ...record }, null, 2)}\n`);
      return;
    }
    const { key } = readEnvFile(options.envFile, { checkout: REPO_ROOT });
    const summary = await runTrials({
      runId: options.runId,
      conditionsPath: resolve(options.conditions),
      trials: options.trials.map((trial) => ({ ...trial, specPath: resolve(trial.specPath) })),
      concurrency: options.concurrency,
      spendLimitUsd: options.spendLimitUsd,
      key,
      backend: dockerBackend(),
      output,
    });
    process.stdout.write(
      `${JSON.stringify({ status: summary.stopped ? 'stopped' : 'done', ...summary }, null, 2)}\n`,
    );
    if (summary.stopped) process.exitCode = 1;
  } catch (error) {
    if (!(error instanceof EvalError)) throw error;
    process.stderr.write(
      `${JSON.stringify({ status: error.code === 'docker-build' ? 'failed' : 'refused', code: error.code, message: error.message })}\n`,
    );
    process.exitCode = error.code === 'docker-build' ? 1 : 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  await main(process.argv.slice(2));
