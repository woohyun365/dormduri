import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { affectedProjects, loadProjectGraph } from './affected-projects.mjs';
import {
  CI_TARGETS,
  PREPARE_COMMANDS,
  PREPARE_INCLUDES,
  PROFILES,
  ciTasks,
} from './ci-targets.mjs';
import {
  changedPathsForComparison,
  formattingScope,
  resolveComparison,
  summarizeChangedPaths,
} from './classify-changes.mjs';
import { affectedTasks, tasksByFile } from './task-affected.mjs';

// The CI plan: the rows that pull request CI runs, chosen by Nx task-level affected over the CI target inputs, and every
// row for a full run (each dev push). A row is one affected project (or a fixed group of small projects) with only its
// affected CI targets, or one part of a long target. It runs in the job of the heaviest profile among its targets
// (scripts/ci/lanes/ci-targets.mjs). ci.yml turns the rows into one matrix per profile job.

// Row table: every CI task belongs to the rows whose project list holds its project and whose target filter takes its
// target. A shard row runs the sharded target with its shard environment, and the two cross-app e2e rows run the e2e target
// with their part of its projects; every other task is in exactly one row.
const WEB_UNIT_TARGETS = ['ci:test', 'ci:test:contracts'];
const STORYBOOK_SHARD_TARGET = 'ci:storybook:visual:shard';
const WEB_BROWSER_SHARD_TARGET = 'ci:e2e:shard';
const BACKOFFICE_STORY_TARGET = 'ci:storybook:check';
const API_SHARD_TARGET = 'ci:test:integration:shard';
const INFRA_CHECK_TARGETS = ['ci:check:static', 'ci:check:runtime'];
// The Web environment of CI for every Web row: a placeholder public URL, Sentry off and no release evidence.
const WEB_ENV = Object.freeze({
  NEXT_PUBLIC_APP_URL: 'https://ci.dormduri.invalid',
  NEXT_PUBLIC_SENTRY_ENABLED: '0',
  NEXT_PUBLIC_SENTRY_PRIVACY_APPROVED: '0',
  NEXT_PUBLIC_SENTRY_RELEASE_EVIDENCE_APPROVED: '0',
  SENTRY_SOURCE_MAP_UPLOAD_ENABLED: '0',
  SENTRY_RELEASE_EVIDENCE_APPROVED: '0',
});
// The Web row adds the account-free Sentry artifact check's sentinel: the build sees it as the token and must not ship it.
const WEB_ROW_ENV = Object.freeze({
  ...WEB_ENV,
  SENTRY_AUTH_TOKEN: 'sentry-ci-secret-must-not-ship',
  SENTRY_ARTIFACT_SECRET_SENTINEL: 'sentry-ci-secret-must-not-ship',
});
// Only the Web static checks get the larger heap, not the unit tests or the build
// (docs/development/troubleshooting/ci/web-eslint-node-heap-oom.md). A row's `targetEnv` applies to that target's Nx call.
const WEB_STATIC_ENV = Object.freeze({ NODE_OPTIONS: '--max-old-space-size=4096' });
// The rows of a sharded target, one runner per shard: each row runs only that target and gives its shard in the variable the
// target's command requires.
const shardRows = ({ count, id, label, target, variable, env, ...row }) =>
  Array.from({ length: count }, (_, index) => ({
    ...row,
    id: `${id}-${index + 1}-of-${count}`,
    label: `${label} ${index + 1}/${count}`,
    only: [target],
    env: { ...env, [variable]: `${index + 1}/${count}` },
  }));
// A row's `area` is the product or policy area it checks, named like the CI lanes before rows (branch readiness counts
// the product areas a change selects).
export const ROWS = Object.freeze([
  {
    id: 'web',
    area: 'web',
    label: 'Web',
    projects: ['web'],
    skip: [...WEB_UNIT_TARGETS, STORYBOOK_SHARD_TARGET, WEB_BROWSER_SHARD_TARGET],
    env: WEB_ROW_ENV,
    targetEnv: { 'ci:lint': WEB_STATIC_ENV, 'ci:typecheck': WEB_STATIC_ENV },
  },
  // The story checks take longer than every other Web target together. Each shard builds the static Storybook it reads
  // (the target's Nx dependency); the Web row keeps the Storybook build check.
  ...shardRows({
    count: 3,
    id: 'web-storybook',
    area: 'web',
    label: 'Web storybook',
    projects: ['web'],
    target: STORYBOOK_SHARD_TARGET,
    variable: 'DORMDURI_WEB_STORYBOOK_SHARD',
    env: WEB_ENV,
  }),
  // Each browser shard builds the app it checks (the target's Nx dependency); the Web row keeps the build for its Sentry
  // check and has no browser check left, so it runs in the static job.
  ...shardRows({
    count: 2,
    id: 'web-browser',
    area: 'web',
    label: 'Web browser',
    projects: ['web'],
    target: WEB_BROWSER_SHARD_TARGET,
    variable: 'DORMDURI_WEB_BROWSER_SHARD',
    env: WEB_ENV,
  }),
  {
    id: 'web-unit',
    area: 'web',
    label: 'Web unit',
    projects: ['web'],
    only: WEB_UNIT_TARGETS,
    env: WEB_ENV,
  },
  { id: 'api', area: 'api', label: 'API', projects: ['api'], skip: [API_SHARD_TARGET] },
  ...shardRows({
    count: 3,
    id: 'api-integration',
    area: 'api',
    label: 'API integration',
    projects: ['api'],
    target: API_SHARD_TARGET,
    variable: 'DORMDURI_API_INTEGRATION_SHARD',
    // The integration global setup bootstraps the database roles; the app connects as one LOGIN user per role.
    env: { DORMDURI_API_INTEGRATION_DATABASE_ROLES: 'separated' },
  }),
  {
    id: 'backoffice-api',
    area: 'backoffice',
    label: 'Backoffice API',
    projects: ['backoffice-api'],
  },
  {
    id: 'backoffice-web',
    area: 'backoffice',
    label: 'Backoffice Web',
    projects: ['backoffice-web'],
    skip: [BACKOFFICE_STORY_TARGET],
  },
  // The story check takes longer than every other backoffice Web target together.
  {
    id: 'backoffice-web-storybook',
    area: 'backoffice',
    label: 'Backoffice Web storybook',
    projects: ['backoffice-web'],
    only: [BACKOFFICE_STORY_TARGET],
  },
  // The cross-app e2e run is split by journey: the variable picks the part of the Playwright config that a row runs
  // (e2e/playwright.config.ts `E2E_PARTS`). Playwright's `--shard` would keep the dependent projects on one shard.
  {
    id: 'e2e',
    area: 'e2e',
    label: 'Cross-app e2e',
    projects: ['e2e'],
    env: { DORMDURI_E2E_PART: 'member' },
  },
  {
    id: 'e2e-operations',
    area: 'e2e',
    label: 'Cross-app e2e operations',
    projects: ['e2e'],
    only: ['ci:test'],
    env: { DORMDURI_E2E_PART: 'operations' },
  },
  // Owner S6PR-Q2: the small library projects share one row.
  {
    id: 'shared',
    area: 'shared',
    label: 'Shared libraries',
    projects: [
      '@repo/shared',
      '@repo/legal-contract',
      '@repo/legal-util',
      '@repo/profile-contract',
      '@repo/profile-util',
      '@repo/account-contract',
      '@repo/safety-contract',
      '@repo/safety-util',
      '@repo/notifications-contract',
      '@repo/product-metrics-contract',
      '@repo/notifications-data-access',
      '@repo/retention-data-access',
      '@repo/support-data-access',
      '@repo/moderation-util',
      '@repo/moderation-data-access',
      '@repo/safety-data-access',
      '@repo/matching-data-access',
      '@repo/account-data-access',
      '@repo/database',
    ],
  },
  // The infra component tests run once in one row with the infra package's lint and typecheck; the infrastructure checks
  // of the tooling component (static validators and the container runtime check) run in their own row.
  {
    id: 'infra-tests',
    area: 'infra',
    label: 'Infra tests',
    projects: [
      'infra',
      'infra-user-host',
      'infra-backoffice-host',
      'infra-observability',
      'infra-aws',
      'infra-database',
      'infra-rehearsal',
      'infra-release',
      'infra-tooling',
      'infra-load-test',
    ],
    skip: INFRA_CHECK_TARGETS,
  },
  {
    id: 'infra-checks',
    area: 'infra',
    label: 'Infrastructure checks',
    projects: ['infra-tooling'],
    only: INFRA_CHECK_TARGETS,
  },
  { id: 'repo-policy', area: 'repoPolicy', label: 'Repository policy', projects: ['ci-tooling'] },
  // Owner S6PR-Q2: the small repository tooling projects share one row.
  {
    id: 'repo-tools',
    area: 'repoPolicy',
    label: 'Repository tools',
    projects: ['repo-contracts', 'ops-tooling', 'repo-artifacts', 'repo-git'],
  },
  {
    id: 'agent-workflow',
    area: 'agentWorkflow',
    label: 'Agent workflow',
    projects: ['agent-workflow'],
  },
]);

// Profile order by the resources its job sets up; a row goes to the heaviest profile of its targets.
const PROFILE_WEIGHT = Object.freeze({ governance: 0, static: 1, container: 2, db: 3, browser: 4 });
// Projects whose Playwright runs need the Chromium headless shell.
const BROWSER_DIRECTORIES = Object.freeze({
  web: 'apps/web',
  'backoffice-web': 'apps/backoffice-web',
  e2e: 'e2e',
});
const FORMATTING_TASK = 'ci-tooling:ci:format';

// Changed paths that no CI target reads on purpose, with why. A tracked file that .gitignore matches is not an Nx project
// file, so no target input sees it; each one needs a place here or a target input (or the plan fails open).
export const NO_CHECK_PATHS = Object.freeze({
  // Next loads .env, .env.local and .env.<mode>[.local] only; no build, test or runtime reads the template.
  'apps/web/.env.example': 'env template that no build, test or runtime loads',
});

const splitTask = (task) => {
  const separator = task.indexOf(':');
  return { project: task.slice(0, separator), target: task.slice(separator + 1) };
};
const rowTakes = (row, task) => {
  const { project, target } = splitTask(task);
  return (
    row.projects.includes(project) &&
    (row.only === undefined || row.only.includes(target)) &&
    !(row.skip ?? []).includes(target)
  );
};

export function rowsForTask(task) {
  return ROWS.filter((row) => rowTakes(row, task)).map((row) => row.id);
}

// The matrix row of a table row for the selected tasks (in CI target table order), or null when none is selected.
function buildRow(row, selected) {
  const tasks = ciTasks().filter((task) => selected.has(task) && rowTakes(row, task));
  if (tasks.length === 0) return null;
  const targets = tasks.map((task) => {
    const { project, target } = splitTask(task);
    return { project, ...CI_TARGETS[project][target] };
  });
  const profile = targets
    .map((target) => target.profile)
    .reduce((heaviest, profile) =>
      PROFILE_WEIGHT[profile] > PROFILE_WEIGHT[heaviest] ? profile : heaviest,
    );
  const named = new Set(targets.map((target) => target.prepare).filter(Boolean));
  const included = new Set([...named].flatMap((name) => PREPARE_INCLUDES[name] ?? []));
  const prepare = [...named].filter((name) => !included.has(name));
  return {
    id: row.id,
    area: row.area,
    label: row.label,
    profile,
    tasks,
    schema: targets.some((target) => target.schema === true),
    prepare: prepare.map((name) => PREPARE_COMMANDS[name]),
    install: targets.every((target) => target.install === 'none') ? 'none' : 'workspace',
    browsers: [
      ...new Set(
        targets
          .filter((target) => target.profile === 'browser')
          .map((target) => BROWSER_DIRECTORIES[target.project]),
      ),
    ],
    env: row.env ?? {},
    targetEnv: row.targetEnv ?? {},
  };
}

export function rowsForTasks(selected) {
  const set = new Set(selected);
  return ROWS.map((row) => buildRow(row, set)).filter(Boolean);
}

export function rowsByProfile(rows) {
  return Object.fromEntries(
    PROFILES.map((profile) => [profile, rows.filter((row) => row.profile === profile)]),
  );
}

// A changed path is covered when a CI target other than the formatting check reads it, when it is an Nx project file (a
// project root holds it and .gitignore does not match it) or when the no-check list names it. An uncovered path keeps
// every row (fail-open), as an unknown path kept every lane before.
export function uncoveredPaths({
  changedPaths,
  matched,
  projectRoots,
  ignored,
  noCheck = NO_CHECK_PATHS,
}) {
  return changedPaths.filter((path) => {
    if ([...(matched.get(path) ?? [])].some((task) => task !== FORMATTING_TASK)) return false;
    if (Object.hasOwn(noCheck, path)) return false;
    const inProject = projectRoots.some((root) => path.startsWith(`${root}/`));
    return !(inProject && !ignored(path));
  });
}

// The selected CI tasks of a pull request: the Nx affected CI tasks, plus every CI target of the type:e2e projects that
// project-level affected marks when the lockfile changed (the cross-app e2e runs the apps with their resolved external
// packages, and task inputs only see the e2e workspace's own packages).
export function selectTasks({ affected, changedPaths, lockfileProjects, graph }) {
  const selected = new Set(Object.keys(affected));
  if (changedPaths.includes('pnpm-lock.yaml'))
    for (const project of lockfileProjects ?? [])
      if ((graph.nodes[project]?.data?.tags ?? []).includes('type:e2e'))
        for (const target of Object.keys(CI_TARGETS[project] ?? {}))
          selected.add(`${project}:${target}`);
  return selected;
}

function gitIgnored(cwd) {
  return (path) => {
    try {
      execFileSync('git', ['check-ignore', '--no-index', '-q', path], { cwd, stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  };
}

// The plan for one comparison: `full` runs every row; `pr` runs the rows of the selected tasks, or every row when Nx
// fails or a changed path is uncovered.
export const EMPTY_COMPARISON_PROJECTS = Object.freeze(['ci-tooling', 'agent-workflow']);

export function planComparison({
  comparison,
  changedPaths,
  mode = 'pr',
  cwd = process.cwd(),
  affected = affectedTasks,
  projectsAffected = affectedProjects,
  graph = null,
  ignored = gitIgnored(cwd),
}) {
  if (mode === 'full')
    return { mode, rows: rowsForTasks(ciTasks()), failOpen: null, uncovered: [] };
  // An empty comparison (a pull request without a diff) still runs the repository policy and agent workflow checks, so
  // the run checks the whole tree's formatting and policy instead of passing without a row.
  if (changedPaths.length === 0)
    return {
      mode,
      rows: rowsForTasks(
        ciTasks().filter((task) => EMPTY_COMPARISON_PROJECTS.includes(task.split(':')[0])),
      ),
      failOpen: null,
      uncovered: [],
    };
  let selected;
  let uncovered = [];
  let failOpen = null;
  try {
    const projectGraph = graph ?? loadProjectGraph({ cwd });
    const tasks = affected({ base: comparison.base, head: comparison.head, cwd });
    const lockfileProjects = changedPaths.includes('pnpm-lock.yaml')
      ? projectsAffected({ base: comparison.base, head: comparison.head, cwd })
      : [];
    selected = selectTasks({
      affected: tasks,
      changedPaths,
      lockfileProjects,
      graph: projectGraph,
    });
    // The explain reasons list every changed path, deleted ones included, that a CI task input matches.
    const matched = tasksByFile(tasks);
    const projectRoots = Object.values(projectGraph.nodes)
      .map((node) => node.data.root)
      .filter((root) => root && root !== '.');
    uncovered = uncoveredPaths({ changedPaths, matched, projectRoots, ignored });
    if (uncovered.length > 0) failOpen = 'uncovered-paths';
  } catch (caught) {
    failOpen = `nx-failed: ${caught instanceof Error ? caught.message.split('\n')[0] : String(caught)}`;
  }
  const rows = failOpen ? rowsForTasks(ciTasks()) : rowsForTasks(selected);
  return { mode, rows, failOpen, uncovered };
}

// The agent workflow row's comparison (OSS-RL P7 ③a): the row checks out one commit, so the plan hands it the mode, the
// comparison base and head and the changed paths with their status in KNU_AGENT_CI, and the suite runner gives the suite
// to the agent harness's own sub-selection (scripts/agents/common/evidence-selector.mjs `ciRun`). A pull request selects
// from the base index of the merge-base; a dev push runs the whole suite under the read trace as that commit's index,
// which needs the installed workspace for the other suite's tests, so the full run's agent workflow row installs. The
// changes are null (the row runs the whole suite) for an imprecise comparison or when their JSON passes
// AGENT_CHANGES_BYTES: the row gets them in one environment string (Linux takes at most 128 KiB per string) and again,
// escaped, inside CI_ROW.
export const AGENT_ROW = 'agent-workflow';
export const AGENT_CI_ENV = 'KNU_AGENT_CI';
export const AGENT_CI_SCHEMA = 'knu-agent-ci/v1';
export const AGENT_CHANGES_BYTES = 32 * 1024;

export function changesForComparison(comparison, cwd = process.cwd()) {
  const output = execFileSync(
    'git',
    [
      'diff',
      '--name-status',
      '--no-renames',
      '--diff-filter=ACDMRTUXB',
      '-z',
      comparison.base,
      comparison.head,
    ],
    { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 },
  );
  const fields = output.split('\0');
  const changes = [];
  for (let index = 0; index + 1 < fields.length && fields[index]; index += 2)
    changes.push({
      status: ['A', 'D'].includes(fields[index][0]) ? fields[index][0] : 'M',
      path: fields[index + 1].replaceAll('\\', '/').replace(/^\.\//u, ''),
    });
  return changes;
}

export function agentRowContext({ mode, comparison, precise, changes = null }) {
  return {
    schema: AGENT_CI_SCHEMA,
    mode,
    base: comparison?.base ?? null,
    head: comparison?.head ?? null,
    strategy: comparison?.strategy ?? 'fail-open',
    changes:
      precise &&
      Array.isArray(changes) &&
      Buffer.byteLength(JSON.stringify(changes)) <= AGENT_CHANGES_BYTES
        ? changes
        : null,
  };
}

export function withAgentContext(rows, context) {
  return rows.map((row) =>
    row.id === AGENT_ROW
      ? {
          ...row,
          ...(context.mode === 'full' ? { install: 'workspace' } : {}),
          env: { ...row.env, [AGENT_CI_ENV]: JSON.stringify(context) },
        }
      : row,
  );
}

// A push to dev runs every row (Owner CI-Q6); the other events run the pull request plan.
export function planMode({ eventName, ref }) {
  return eventName === 'push' && ref === 'refs/heads/dev' ? 'full' : 'pr';
}

export const PLAN_LOG_PREFIX = 'ci plan rows: ';

// One log line the Actions performance collector reads back: the mode, the fail-open reason and the row ids.
export function planLogLine(plan) {
  return `${PLAN_LOG_PREFIX}${JSON.stringify({ mode: plan.mode, failOpen: plan.failOpen, rows: plan.rows.map((row) => row.id) })}`;
}

export function parsePlanLogLine(text) {
  const line = String(text ?? '')
    .split(/\r?\n/u)
    .map((value) => value.replace(/^\S+Z\s/u, ''))
    .find((value) => value.startsWith(PLAN_LOG_PREFIX));
  return line === undefined ? undefined : JSON.parse(line.slice(PLAN_LOG_PREFIX.length));
}

function readEvent(eventPath) {
  return eventPath ? JSON.parse(readFileSync(eventPath, 'utf8')) : {};
}

// The GitHub outputs of the plan job: one matrix JSON and row count per profile, the formatting scope that the formatting
// target reads, and for a full run the row ids that the pull request plan picks for the pushed range (the missed-row
// check of the CI summary).
// A pull request event names the base branch tip, which can be ahead of the pull request's fork point. Nx affected
// compares from the merge-base, so the plan does too: a path that only the base branch changed is not this pull
// request's path (it would be uncovered and keep every row). The shared comparison (`resolveComparison`, which other
// readers take as it is) keeps the event base; only the plan's range moves.
export function planRange(comparison, cwd = process.cwd()) {
  if (comparison.strategy !== 'event-sha') return comparison;
  try {
    const mergeBase = execFileSync('git', ['merge-base', comparison.base, comparison.head], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
    if (/^[0-9a-f]{40}$/u.test(mergeBase) && mergeBase !== comparison.head)
      return { ...comparison, base: mergeBase };
  } catch {
    // Unrelated histories keep the event base.
  }
  return comparison;
}

export function planGithubEvent({
  eventName = process.env.GITHUB_EVENT_NAME,
  eventPath = process.env.GITHUB_EVENT_PATH,
  githubSha = process.env.GITHUB_SHA,
  ref = process.env.GITHUB_REF,
  cwd = process.cwd(),
  affected = affectedTasks,
  projectsAffected = affectedProjects,
  graph = null,
  ignored = gitIgnored(cwd),
} = {}) {
  const mode = planMode({ eventName, ref });
  let comparison = null;
  let changedPaths = [];
  let comparisonError = null;
  try {
    comparison = planRange(
      resolveComparison({ eventName, event: readEvent(eventPath), githubSha, cwd }),
      cwd,
    );
    changedPaths = changedPathsForComparison(comparison, cwd);
  } catch (caught) {
    comparisonError = caught instanceof Error ? caught.message : String(caught);
  }
  const plan = comparisonError
    ? {
        mode,
        rows: rowsForTasks(ciTasks()),
        failOpen: `comparison-failed: ${comparisonError.split('\n')[0]}`,
        uncovered: [],
      }
    : planComparison({
        comparison,
        changedPaths,
        mode,
        cwd,
        affected,
        projectsAffected,
        graph,
        ignored,
      });
  // The pull request selection for the pushed range, which the full run's failed rows are checked against.
  let pullRequestRows = null;
  if (mode === 'full' && comparison && comparison.strategy === 'event-sha') {
    const pr = planComparison({
      comparison,
      changedPaths,
      mode: 'pr',
      cwd,
      affected,
      projectsAffected,
      graph,
      ignored,
    });
    pullRequestRows = pr.failOpen ? 'fail-open' : pr.rows.map((row) => row.id);
  }
  // The formatting check covers the changed files only on a precise pull request comparison whose plan picked its rows;
  // a full run, a fallback comparison and a fail-open plan check the whole tree.
  const precise = !comparisonError && ['event-sha', 'merge-base'].includes(comparison?.strategy);
  const formatting =
    precise && mode === 'pr' && !plan.failOpen ? formattingScope(changedPaths) : 'full';
  if (plan.rows.some((row) => row.id === AGENT_ROW)) {
    let changes = null;
    try {
      changes = precise ? changesForComparison(comparison, cwd) : null;
    } catch {
      changes = null;
    }
    plan.rows = withAgentContext(
      plan.rows,
      agentRowContext({ mode, comparison, precise, changes }),
    );
  }
  const byProfile = rowsByProfile(plan.rows);
  const outputs = {
    mode,
    fail_open: plan.failOpen ?? '',
    uncovered_paths_json: JSON.stringify(plan.uncovered.slice(0, 50)),
    pull_request_rows_json: JSON.stringify(pullRequestRows),
    formatting_scope: formatting,
    formatting_paths_json: JSON.stringify(formatting === 'changed' ? changedPaths : []),
    ...summarizeChangedPaths(changedPaths),
    comparison_base: comparison?.base ?? '',
    comparison_head: comparison?.head ?? '',
    comparison_strategy: comparison?.strategy ?? 'fail-open',
    ...Object.fromEntries(
      PROFILES.flatMap((profile) => [
        [`${profile}_rows`, JSON.stringify(byProfile[profile])],
        [`${profile}_count`, String(byProfile[profile].length)],
      ]),
    ),
  };
  return { plan, outputs, comparison, changedPaths };
}

function appendGithubOutputs(path, values) {
  appendFileSync(
    path,
    `${Object.entries(values)
      .map(([key, value]) => `${key}=${typeof value === 'string' ? value : JSON.stringify(value)}`)
      .join('\n')}\n`,
  );
}

const isDirectExecution =
  process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isDirectExecution) {
  const { plan, outputs } = planGithubEvent();
  if (process.env.GITHUB_OUTPUT) appendGithubOutputs(process.env.GITHUB_OUTPUT, outputs);
  process.stdout.write(`${planLogLine(plan)}\n`);
  process.stdout.write(`${JSON.stringify(outputs, null, 2)}\n`);
}
