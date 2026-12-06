// The docker backend of the eval runner: every docker command the runner runs, built by `dockerCommands`. Cleanup is
// only `docker compose -p <project> down -v`; no command removes anything else. The executor runs through the
// in-container `executor` wrapper, which ends its whole process group at the time cap (a signal to the docker client
// does not reach a process in the container); the host timers are backstops past the in-container caps.
import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

import {
  CONTAINER,
  HIDDEN_TEST_SECONDS,
  IN_CONTAINER,
  KEY_VARIABLE,
  KILL_GRACE_SECONDS,
  TIMEOUT_EXIT,
} from './constants.mjs';
import { EvalError, RUNNER_DIRECTORY } from './files.mjs';

export const COMPOSE_FILE = join(RUNNER_DIRECTORY, 'compose.yml');
const SERVICE = 'trial';
const KILL_GRACE_MS = KILL_GRACE_SECONDS * 1000;
const BACKSTOP_MARGIN_MS = 60_000;
// Every in-container command but the executor ends within the hidden test cap.
const EXEC_BACKSTOP_MS = HIDDEN_TEST_SECONDS * 1000 + KILL_GRACE_MS + BACKSTOP_MARGIN_MS;

export const executorCommand = (seconds, args) => [
  'node',
  IN_CONTAINER,
  'executor',
  '--seconds',
  String(seconds),
  '--',
  'claude',
  ...args,
];

export const dockerCommands = {
  inspect: (digest) => ['image', 'inspect', '--format', '{{json .Config.Labels}}', digest],
  build: ({ context, dockerfile, platform, buildArgs, labels, iidfile }) => [
    'build',
    '--platform',
    platform,
    '--file',
    dockerfile,
    ...Object.entries(buildArgs).flatMap(([name, value]) => ['--build-arg', `${name}=${value}`]),
    ...Object.entries(labels).flatMap(([name, value]) => ['--label', `${name}=${value}`]),
    '--iidfile',
    iidfile,
    context,
  ],
  up: (project, composeFile) => [
    'compose',
    '-p',
    project,
    '-f',
    composeFile,
    'up',
    '--detach',
    '--wait',
  ],
  // `env` items are `NAME=value`, or `NAME` for a value the docker client passes from its own env (the key).
  exec: (project, composeFile, env, command) => [
    'compose',
    '-p',
    project,
    '-f',
    composeFile,
    'exec',
    '-T',
    '--workdir',
    CONTAINER.repo,
    ...env.flatMap((item) => ['--env', item]),
    SERVICE,
    ...command,
  ],
  down: (project) => ['compose', '-p', project, 'down', '-v'],
};

// The key goes by name, so its value is in the docker client env and never in an argument list.
const envArgs = (env) =>
  Object.entries(env).map(([name, value]) => (name === KEY_VARIABLE ? name : `${name}=${value}`));
const clientEnv = (env, composeEnv) => ({
  ...process.env,
  ...composeEnv,
  ...(Object.hasOwn(env, KEY_VARIABLE) ? { [KEY_VARIABLE]: env[KEY_VARIABLE] } : {}),
});

// Ends a docker client at its backstop: SIGTERM, then SIGKILL after the grace.
const backstop = (child, ms, onFire) =>
  setTimeout(() => {
    onFire();
    child.kill('SIGTERM');
    setTimeout(() => child.kill('SIGKILL'), KILL_GRACE_MS).unref();
  }, ms);

export function dockerBackend({
  composeFile = COMPOSE_FILE,
  docker = 'docker',
  execBackstopMs = EXEC_BACKSTOP_MS,
  executorMarginMs = KILL_GRACE_MS + BACKSTOP_MARGIN_MS,
} = {}) {
  const projects = new Map();
  const composeEnvOf = (project) => {
    const composeEnv = projects.get(project);
    if (!composeEnv) throw new EvalError('backend-error', `compose project ${project} is not up`);
    return composeEnv;
  };
  return {
    inspectImage(digest) {
      const run = spawnSync(docker, dockerCommands.inspect(digest), { encoding: 'utf8' });
      if (run.status !== 0) return null;
      try {
        return { labels: JSON.parse(run.stdout) ?? {} };
      } catch {
        return null;
      }
    },

    async up({ project, image, cpus, memLimit, outputDir }) {
      const composeEnv = {
        EVAL_IMAGE: image,
        EVAL_CPUS: String(cpus),
        EVAL_MEM_LIMIT: memLimit,
        EVAL_OUTPUT_DIR: outputDir,
      };
      projects.set(project, composeEnv);
      const started = spawnSync(docker, dockerCommands.up(project, composeFile), {
        env: clientEnv({}, composeEnv),
        encoding: 'utf8',
      });
      if (started.status !== 0)
        throw new EvalError(
          'backend-error',
          `compose up exit ${started.status}: ${(started.stderr ?? '').slice(-400)}`,
        );
    },

    // An in-container command that outlives the backstop is a backend error (its compose project still goes down).
    async exec({ project, command, env, stdin }) {
      const composeEnv = composeEnvOf(project);
      return new Promise((resolvePromise, rejectPromise) => {
        const child = spawn(
          docker,
          dockerCommands.exec(project, composeFile, envArgs(env), command),
          {
            env: clientEnv(env, composeEnv),
            stdio: ['pipe', 'pipe', 'ignore'],
          },
        );
        const chunks = [];
        child.stdout.on('data', (chunk) => chunks.push(chunk));
        let expired = false;
        const timer = backstop(child, execBackstopMs, () => {
          expired = true;
        });
        child.on('error', (error) => {
          clearTimeout(timer);
          rejectPromise(new EvalError('backend-error', `exec: ${error.message}`));
        });
        child.on('close', (code) => {
          clearTimeout(timer);
          if (expired)
            rejectPromise(
              new EvalError(
                'backend-error',
                `exec ${command[2] ?? command[0]} passed its ${execBackstopMs / 1000} s backstop`,
              ),
            );
          else resolvePromise({ exitCode: code, stdout: Buffer.concat(chunks).toString('utf8') });
        });
        child.stdin.on('error', () => {});
        child.stdin.end(stdin ?? '');
      });
    },

    // The in-container wrapper caps the executor at the time cap; the host timer is a backstop past it.
    async runExecutor({ project, args, env, prompt, onLine, timeoutMs }) {
      const composeEnv = composeEnvOf(project);
      return new Promise((resolvePromise) => {
        const seconds = Math.ceil(timeoutMs / 1000);
        const child = spawn(
          docker,
          dockerCommands.exec(project, composeFile, envArgs(env), executorCommand(seconds, args)),
          { env: clientEnv(env, composeEnv), stdio: ['pipe', 'pipe', 'ignore'] },
        );
        let timedOut = false;
        const timer = backstop(child, seconds * 1000 + executorMarginMs, () => {
          timedOut = true;
        });
        // Both ends: the process exit and the last stdout line.
        const lines = createInterface({ input: child.stdout });
        lines.on('line', onLine);
        const linesClosed = new Promise((done) => lines.on('close', done));
        child.on('close', async (code) => {
          clearTimeout(timer);
          await linesClosed;
          resolvePromise({ exitCode: code, timedOut: timedOut || code === TIMEOUT_EXIT });
        });
        child.stdin.on('error', () => {});
        child.stdin.end(prompt);
      });
    },

    // { exitCode, detail }: a failed `down -v` is the caller's to report.
    async down({ project }) {
      projects.delete(project);
      const run = spawnSync(docker, dockerCommands.down(project), { encoding: 'utf8' });
      return {
        exitCode: run.status,
        detail: run.status === 0 ? null : (run.stderr ?? '').slice(-400),
      };
    },
  };
}
