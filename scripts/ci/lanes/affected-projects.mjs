import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The Nx project graph and project-level affected. The CI plan (ci-plan.mjs) selects rows by task-level affected
// (task-affected.mjs); project-level affected stays for the lockfile rule of the cross-app e2e rows, branch readiness
// and the Dockerfile workspace check.

// One Nx run per call: no daemon, no Nx Cloud, no terminal UI.
export const NX_ENV = Object.freeze({ NX_DAEMON: 'false', NX_NO_CLOUD: 'true', NX_TUI: 'false' });
// A run that hangs is killed and throws like a failed run, so the plan keeps every row before the plan job's own limit
// (ci.yml timeout-minutes) ends the job without outputs.
export const NX_TIMEOUT_MS = 120_000;

function runNx(cwd, args, run) {
  return run(join(cwd, 'node_modules', '.bin', 'nx'), args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...NX_ENV },
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: NX_TIMEOUT_MS,
  });
}

// The project graph of the working tree (`nx graph --file`): `nodes` keyed by project name with `data.root`, and
// `dependencies` keyed by the depending project.
export function loadProjectGraph({ cwd = process.cwd(), run = execFileSync } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'nx-graph-'));
  try {
    const file = join(directory, 'graph.json');
    runNx(cwd, ['graph', `--file=${file}`], run);
    return JSON.parse(readFileSync(file, 'utf8')).graph;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

// Every project that depends on one of the given projects, directly or through other projects (the given ones left out).
function dependentsClosure(graph, projects) {
  const dependents = new Map();
  for (const [source, edges] of Object.entries(graph.dependencies))
    for (const { target } of edges)
      if (Object.hasOwn(graph.nodes, target))
        dependents.set(target, [...(dependents.get(target) ?? []), source]);
  const found = new Set();
  const queue = [...projects];
  while (queue.length > 0)
    for (const dependent of dependents.get(queue.shift()) ?? [])
      if (!found.has(dependent) && !projects.includes(dependent)) {
        found.add(dependent);
        queue.push(dependent);
      }
  return [...found];
}

// Projects that depend on the given project, directly or through other projects. The cross-app e2e workspace must have
// none: an app's tests import the apps, never the e2e workspace (scripts/ci/lanes/project-graph-boundary.mjs).
export function projectsDependingOn(graph, project) {
  return dependentsClosure(graph, [project]).sort();
}

// Projects Nx marks as affected between two commits (both given, as the CI plan passes them), or between a base
// commit and the working tree with its uncommitted and untracked files (head omitted, as branch readiness passes it).
// Project-level `nx show projects --affected` follows dependents, so a change to a library selects its dependents.
export function affectedProjects({ base, head, cwd = process.cwd(), run = execFileSync }) {
  if (!base) throw new Error('Nx affected needs a base commit');
  const args = ['show', 'projects', '--affected', `--base=${base}`];
  if (head) args.push(`--head=${head}`);
  args.push('--json');
  const projects = JSON.parse(runNx(cwd, args, run));
  if (!Array.isArray(projects) || projects.some((project) => typeof project !== 'string'))
    throw new Error('Nx affected output is not a project name list');
  return [...projects].sort();
}
