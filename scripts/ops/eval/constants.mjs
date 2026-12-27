// Runner-version constants of the eval runner. Every value the executor receives comes from a trial spec field or from
// this file (README `Executor 입력` table). This file is part of the runner digest, so a spec built for one
// runner version refuses another (`run` check 3).
export const CONTAINER = Object.freeze({
  repo: '/work/repo',
  home: '/eval-home',
  out: '/eval-out',
  runner: '/opt/eval',
});
export const IN_CONTAINER = `${CONTAINER.runner}/container/in-container.mjs`;

// Time bounds. Inside the container a capped command runs in a process group of its own, which gets SIGTERM at its cap
// and SIGKILL after the grace; the executor wrapper then exits TIMEOUT_EXIT. The hidden test has a cap of its own.
export const KILL_GRACE_SECONDS = 10;
export const TIMEOUT_EXIT = 124;
export const HIDDEN_TEST_SECONDS = 600;

// The repository copy keeps one local branch at the base commit: the in-container preflight of the workflow arm requires
// `baseline.branch` in the `claude:preflight` report, which is null on a detached HEAD (the command itself exits 0).
export const COPY_BRANCH = 'eval-base';

export const KEY_VARIABLE = 'ANTHROPIC_API_KEY';
export const SIDECAR_DATABASE_URL =
  'postgresql://dormduri_dev:dormduri_dev_password@db:5432/dormduri';
// The executor env besides the key: the sidecar DB and an empty HOME.
export const CONSTANT_ENV = Object.freeze({
  DATABASE_URL: SIDECAR_DATABASE_URL,
  HOME: CONTAINER.home,
});

// Output format (stream JSON lines) and the question answer path: an MCP permission prompt tool baked into the image.
export const OUTPUT_FORMAT_ARGS = Object.freeze(['--output-format', 'stream-json', '--verbose']);
export const ANSWER_SERVER = 'eval';
export const ANSWER_TOOL = 'answer';
export const ANSWER_ARGS = Object.freeze([
  '--mcp-config',
  `${CONTAINER.runner}/container/mcp.json`,
  '--permission-prompt-tool',
  `mcp__${ANSWER_SERVER}__${ANSWER_TOOL}`,
]);
export const EXCHANGE_DIRECTORY = 'exchange';
export const QUESTION_TOOL = 'AskUserQuestion';
export const DEFAULT_ANSWER = '표에 없음: 합리적 기본값으로 진행하고 기록';
export const DENY_MESSAGE =
  'Nobody can approve this request in this run. Do not retry it; continue without it.';

export const RATE_LIMIT_STATUS = 429;
export const RATE_LIMIT_BACKOFF_SECONDS = Object.freeze([30, 60, 120]);
export const MAX_CONCURRENCY = 2;
export const SPEND_GUARD_RATIO = 0.8;

export const LABELS = Object.freeze({
  baseSha: 'dormduri.eval.base-sha',
  buildInput: 'dormduri.eval.build-input',
  nodeImage: 'dormduri.eval.node-image',
});

// The app Dockerfiles whose `ARG NODE_IMAGE=` line pins a base's Node image, in the order `build` looks for them in the
// copy: the current place, then the place before the app moved (bases before that move).
export const NODE_PIN_FILES = Object.freeze([
  'apps/api/docker/Dockerfile',
  'infra/deploy/api/Dockerfile',
]);

export const COMPOSE_TOKEN = /^[a-z0-9]{1,24}$/u;

// The `API secret key` pattern of scripts/git/tracked-scope.mjs (not exported there). A test binds the two
// sources.
export const API_SECRET_KEY_PATTERN = /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}/u;

// Workflow arm review runner observations: run plan files the review runner wrote in the copy and the time of each
// `review-run` call in the transcript.
export const RUN_PLAN_SCHEMA = 'evidence-selector-run-plan/v1';
export const REVIEW_RUN_COMMAND = /\breview-run\b/u;

export const MASK_COMMAND = Object.freeze(['scripts/htyc.mjs', 'common:identifier-mask']);
