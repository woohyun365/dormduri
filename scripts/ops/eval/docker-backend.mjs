// The docker backend of the eval runner: every docker command the runner runs, built by `dockerCommands`. Cleanup is
// only `docker compose -p <project> down -v`; no command removes anything else.
import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

import { CONTAINER, KEY_VARIABLE } from './constants.mjs';
import { EvalError, RUNNER_DIRECTORY } from './files.mjs';

export const COMPOSE_FILE = join(RUNNER_DIRECTORY, 'compose.yml');
const SERVICE = 'trial';
const KILL_GRACE_MS = 10_000;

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

export function dockerBackend({ composeFile = COMPOSE_FILE, docker = 'docker' } = {}) {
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

    async exec({ project, command, env, stdin }) {
      const run = spawnSync(
        docker,
        dockerCommands.exec(project, composeFile, envArgs(env), command),
        {
          env: clientEnv(env, composeEnvOf(project)),
          input: stdin ?? '',
          encoding: 'utf8',
          maxBuffer: 1024 * 1024 * 1024,
        },
      );
      return { exitCode: run.status, stdout: run.stdout ?? '' };
    },

    runExecutor({ project, args, env, prompt, onLine, timeoutMs }) {
      return new Promise((resolvePromise) => {
        const child = spawn(
          docker,
          dockerCommands.exec(project, composeFile, envArgs(env), ['claude', ...args]),
          { env: clientEnv(env, composeEnvOf(project)), stdio: ['pipe', 'pipe', 'ignore'] },
        );
        let timedOut = false;
        const timer = setTimeout(() => {
          timedOut = true;
          child.kill('SIGTERM');
          setTimeout(() => child.kill('SIGKILL'), KILL_GRACE_MS).unref();
        }, timeoutMs);
        // Both ends: the process exit and the last stdout line.
        const lines = createInterface({ input: child.stdout });
        lines.on('line', onLine);
        const linesClosed = new Promise((done) => lines.on('close', done));
        child.on('close', async (code) => {
          clearTimeout(timer);
          await linesClosed;
          resolvePromise({ exitCode: code, timedOut });
        });
        child.stdin.end(prompt);
      });
    },

    async down({ project }) {
      projects.delete(project);
      spawnSync(docker, dockerCommands.down(project), { encoding: 'utf8' });
    },
  };
}
