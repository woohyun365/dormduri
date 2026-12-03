import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Nx projects (package.json workspaces, nx.json) and the CI lane that builds and tests each one. The Legal domain
// libraries are built, linted and tested by the Shared contract gate with the shared package. The three library
// projects have no lane of their own: Nx also marks every project that depends on a changed library, and those
// projects' lanes run.
export const PROJECT_LANES = Object.freeze({
  web: 'web',
  api: 'api',
  'backoffice-web': 'backoffice',
  'backoffice-api': 'backoffice',
  '@repo/shared': 'shared',
  '@repo/legal-contract': 'shared',
  '@repo/legal-util': 'shared',
  e2e: 'e2e',
  'infra-contract-tests': 'infra',
});
export const LIBRARY_PROJECTS = Object.freeze([
  '@repo/database',
  '@repo/eslint-config',
  '@repo/tsconfig',
]);
// The repository tooling projects (scripts/*/project.json) have no product lane: the classifier's path rules select the
// policy and infra lanes their files feed.
export const TOOLING_PROJECTS = Object.freeze([
  'agent-workflow',
  'ci-tooling',
  'infra-scripts',
  'observability-scripts',
  'ops-tooling',
  'repo-artifacts',
  'repo-contracts',
  'repo-git',
]);
export const PROJECT_LANE_NAMES = Object.freeze([
  'web',
  'api',
  'backoffice',
  'shared',
  'e2e',
  'infra',
]);

// Every project the graph knows maps to a lane or is a library or tooling project. A project this map does not know throws, so the caller
// keeps every lane (fail-open) until the project gets its lane.
export function lanesForProjects(projects) {
  const lanes = Object.fromEntries(PROJECT_LANE_NAMES.map((lane) => [lane, false]));
  for (const project of projects) {
    if (Object.hasOwn(PROJECT_LANES, project)) lanes[PROJECT_LANES[project]] = true;
    else if (!LIBRARY_PROJECTS.includes(project) && !TOOLING_PROJECTS.includes(project))
      throw new Error(
        `Nx project ${project} has no CI lane (scripts/ci/lanes/affected-projects.mjs)`,
      );
  }
  return lanes;
}

// One Nx run per call: no daemon, no Nx Cloud, no terminal UI.
export const NX_ENV = Object.freeze({ NX_DAEMON: 'false', NX_NO_CLOUD: 'true', NX_TUI: 'false' });
// A run that hangs is killed and throws like a failed run, so the caller keeps every lane before the classify job's own
// limit (ci.yml timeout-minutes) ends the job without outputs.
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

// The projects a change to these files affects on this graph: the project whose root holds each file and every project
// that depends on one of them. It is what `nx show projects --affected` returns for files inside project roots; Nx's
// own analysis of the lockfile and root files is only in the real command.
export function projectsForFiles(graph, paths) {
  const roots = Object.entries(graph.nodes)
    .map(([name, node]) => [name, node.data.root])
    .filter(([, root]) => root && root !== '.')
    .sort(([, left], [, right]) => right.length - left.length);
  const touched = new Set();
  for (const path of paths) {
    const owner = roots.find(([, root]) => path.startsWith(`${root}/`));
    if (owner) touched.add(owner[0]);
  }
  return [...touched, ...dependentsClosure(graph, [...touched])].sort();
}

// Projects that depend on the given project, directly or through other projects. The cross-app e2e workspace must have
// none: an app's tests import the apps, never the e2e workspace (scripts/ci/lanes/project-graph-boundary.mjs).
export function projectsDependingOn(graph, project) {
  return dependentsClosure(graph, [project]).sort();
}

// Projects Nx marks as affected between two commits (both given, as the CI classify job passes them), or between a base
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

// The single log line the classify job prints, which the Actions performance collector reads back.
export const AFFECTED_LOG_PREFIX = 'nx affected projects: ';

export function affectedLogLine(projects) {
  return `${AFFECTED_LOG_PREFIX}${projects === null ? 'failed' : JSON.stringify(projects)}`;
}

export function parseAffectedLogLine(text) {
  const match = String(text ?? '').match(/nx affected projects: (failed|\[[^\]\r\n]*\])/u);
  if (!match) return undefined;
  return match[1] === 'failed' ? null : JSON.parse(match[1]);
}
