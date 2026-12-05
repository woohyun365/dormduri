import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

import { NX_ENV, NX_TIMEOUT_MS } from './affected-projects.mjs';
import { CI_TARGET_NAMES, isCiTask } from './ci-targets.mjs';

// Nx task-level affected: the CI tasks whose inputs a change touches. `nx affected -t <targets> --explain stdout` prints
// each affected task with its reasons (`input-file` with the file and the matched input pattern, `npm-package` and
// `external-dependencies` for a lockfile change, and the like). Tasks that only run as another task's prerequisite are
// under `upstream`, not `affected`, and the tasks of a target that is not a CI target in ci-targets.mjs (an aggregate
// script of the same name pattern) are left out.
export function affectedTasks({
  base,
  head,
  files,
  targets = CI_TARGET_NAMES,
  cwd = process.cwd(),
  run = execFileSync,
}) {
  const args = ['affected', '-t', targets.join(','), '--explain', 'stdout'];
  if (files !== undefined) {
    if (files.length === 0) return {};
    args.push(`--files=${files.join(',')}`);
  } else {
    if (!base) throw new Error('Nx affected needs a base commit or a file list');
    args.push(`--base=${base}`);
    if (head) args.push(`--head=${head}`);
  }
  const output = run(join(cwd, 'node_modules', '.bin', 'nx'), args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...NX_ENV },
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: NX_TIMEOUT_MS,
    maxBuffer: 256 * 1024 * 1024,
  });
  const explained = JSON.parse(output.slice(output.indexOf('{')));
  if (!explained || typeof explained.affected !== 'object') {
    throw new Error('nx affected --explain printed no affected tasks');
  }
  return Object.fromEntries(
    Object.entries(explained.affected).filter(([task]) => {
      const separator = task.indexOf(':');
      return isCiTask(task.slice(0, separator), task.slice(separator + 1));
    }),
  );
}

// For each given file, the CI tasks whose inputs it matches (input-file reasons only).
export function tasksByFile(affected) {
  const result = new Map();
  for (const [task, reasons] of Object.entries(affected))
    for (const reason of reasons)
      if (reason.kind === 'input-file' && reason.file)
        result.set(reason.file, new Set([...(result.get(reason.file) ?? []), task]));
  return result;
}

// Linux caps one command-line argument at 128 KiB, so a long file list goes to Nx in parts; the selections are merged.
export const FILES_ARGUMENT_LIMIT = 100_000;

export function tasksForFiles({ files, cwd = process.cwd(), run = execFileSync }) {
  const result = new Map();
  let part = [];
  let length = 0;
  const flush = () => {
    if (part.length === 0) return;
    for (const [file, tasks] of tasksByFile(affectedTasks({ files: part, cwd, run })))
      result.set(file, new Set([...(result.get(file) ?? []), ...tasks]));
    part = [];
    length = 0;
  };
  for (const file of files) {
    if (length + file.length + 1 > FILES_ARGUMENT_LIMIT) flush();
    part.push(file);
    length += file.length + 1;
  }
  flush();
  return result;
}
