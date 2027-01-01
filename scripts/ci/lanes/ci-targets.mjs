// The CI targets of each Nx project: the targets that pull request CI selects by task-level affected and that a full run
// (every dev push) runs, with what each one needs from the job that runs it. A target's command and inputs live in its
// project configuration (package.json `nx.targets` and scripts, project.json); its inputs decide when a change selects it
// (nx.json namedInputs and targetDefaults). ci-targets.test.mjs checks the table against the Nx project graph, checks that
// every CI target declares its external dependencies, and checks that every tracked test file runs in exactly one CI target
// (test-ownership.mjs).
//
// profile: the job a target needs. static (no service), db (PostgreSQL service), browser (PostgreSQL and the Playwright
// headless shell), container (Docker), governance (repository tooling tests).
// schema: the target needs the CI database schema migrated before its preparation (TypedSQL generation reads it).
// prepare: the preparation the target needs once per row (PREPARE_COMMANDS).
// install: 'none' when the target imports no installed package; the default installs the workspace.

export const PROFILES = Object.freeze(['static', 'db', 'browser', 'container', 'governance']);

export const PREPARE_COMMANDS = Object.freeze({
  shared: 'pnpm shared:build',
  api: 'pnpm api:prepare',
  'backoffice-api': 'pnpm backoffice-api:prepare',
  database: 'pnpm --filter @repo/database prisma:generate',
});
// The preparations another one already runs: the API preparations build the shared libraries, and the backoffice API
// preparation also generates the database client. A row runs each step once.
export const PREPARE_INCLUDES = Object.freeze({
  api: ['shared'],
  'backoffice-api': ['shared', 'database'],
});

const target = (profile, extra = {}) => Object.freeze({ profile, ...extra });
const sharedStatic = target('static', { prepare: 'shared' });
// The libraries the shared build builds are checked after it, as the earlier Shared contract gate built them once before its
// checks: their sources and tests import the packages by name, whose entry is the built dist, and a CI checkout has none.
const sharedLibrary = sharedStatic;
const apiDb = target('db', { schema: true, prepare: 'api' });
const dataAccessLibrary = target('db', { schema: true, prepare: 'database' });
const backofficeApiDb = target('db', { schema: true, prepare: 'backoffice-api' });
const libraryStatic = target('static');
const governance = target('governance');

export const CI_TARGETS = Object.freeze({
  web: Object.freeze({
    'ci:lint': sharedStatic,
    'ci:typecheck': sharedStatic,
    'ci:build': sharedStatic,
    'ci:sentry:verify': sharedStatic,
    'ci:storybook:build': sharedStatic,
    'ci:storybook:visual:shard': target('browser', { prepare: 'shared' }),
    'ci:e2e:shard': target('browser', { prepare: 'shared' }),
    'ci:test': sharedStatic,
    'ci:test:contracts': target('static'),
    'ci:image': target('static'),
  }),
  api: Object.freeze({
    'ci:lint': apiDb,
    'ci:typecheck': apiDb,
    'ci:test:unit': apiDb,
    'ci:test:e2e': apiDb,
    'ci:test:stress': apiDb,
    'ci:build': apiDb,
    'ci:test:integration:shard': apiDb,
    'ci:schema-diff': target('db', { schema: true }),
    'ci:compose': target('static'),
    'ci:image': target('static'),
  }),
  'backoffice-api': Object.freeze({
    'ci:lint': backofficeApiDb,
    'ci:typecheck': backofficeApiDb,
    'ci:test:unit': backofficeApiDb,
    'ci:test:integration': backofficeApiDb,
    'ci:build': backofficeApiDb,
    'ci:image': target('static'),
  }),
  'backoffice-web': Object.freeze({
    'ci:lint': sharedStatic,
    'ci:typecheck': sharedStatic,
    'ci:test': sharedStatic,
    'ci:build': sharedStatic,
    'ci:storybook:build': sharedStatic,
    'ci:storybook:check': target('browser', { prepare: 'shared' }),
    'ci:e2e': target('browser', { schema: true, prepare: 'backoffice-api' }),
    'ci:image': target('static'),
  }),
  e2e: Object.freeze({
    'ci:lint': backofficeApiDb,
    'ci:typecheck': backofficeApiDb,
    'ci:test': target('browser', { schema: true, prepare: 'backoffice-api' }),
    'ci:graph-boundary': target('static'),
  }),
  '@repo/shared': Object.freeze({
    'ci:lint': sharedLibrary,
    'ci:typecheck': sharedLibrary,
    'ci:test': sharedLibrary,
  }),
  '@repo/legal-contract': Object.freeze({
    'ci:lint': sharedLibrary,
    'ci:typecheck': sharedLibrary,
    'ci:test': sharedLibrary,
  }),
  '@repo/legal-util': Object.freeze({
    'ci:lint': sharedLibrary,
    'ci:typecheck': sharedLibrary,
    'ci:test': sharedLibrary,
  }),
  '@repo/profile-contract': Object.freeze({
    'ci:lint': sharedLibrary,
    'ci:typecheck': sharedLibrary,
    'ci:test': sharedLibrary,
  }),
  '@repo/profile-util': Object.freeze({
    'ci:lint': sharedLibrary,
    'ci:typecheck': sharedLibrary,
    'ci:test': sharedLibrary,
  }),
  '@repo/account-contract': Object.freeze({
    'ci:lint': sharedLibrary,
    'ci:typecheck': sharedLibrary,
    'ci:test': sharedLibrary,
  }),
  '@repo/safety-contract': Object.freeze({
    'ci:lint': sharedLibrary,
    'ci:typecheck': sharedLibrary,
    'ci:test': sharedLibrary,
  }),
  '@repo/safety-util': Object.freeze({
    'ci:lint': sharedLibrary,
    'ci:typecheck': sharedLibrary,
    'ci:test': sharedLibrary,
  }),
  '@repo/moderation-util': Object.freeze({
    'ci:lint': sharedLibrary,
    'ci:typecheck': sharedLibrary,
    'ci:test': sharedLibrary,
  }),
  '@repo/notifications-contract': Object.freeze({
    'ci:lint': sharedLibrary,
    'ci:typecheck': sharedLibrary,
    'ci:test': sharedLibrary,
  }),
  '@repo/product-metrics-contract': Object.freeze({
    'ci:lint': sharedLibrary,
    'ci:typecheck': sharedLibrary,
    'ci:test': sharedLibrary,
  }),
  // A data-access library imports the database client by name: its checks run after the client generation from the
  // migrated schema, and their dependsOn builds the library and the packages it imports.
  '@repo/notifications-data-access': Object.freeze({
    'ci:lint': dataAccessLibrary,
    'ci:typecheck': dataAccessLibrary,
    'ci:test': dataAccessLibrary,
  }),
  '@repo/retention-data-access': Object.freeze({
    'ci:lint': dataAccessLibrary,
    'ci:typecheck': dataAccessLibrary,
    'ci:test': dataAccessLibrary,
  }),
  '@repo/support-data-access': Object.freeze({
    'ci:lint': dataAccessLibrary,
    'ci:typecheck': dataAccessLibrary,
    'ci:test': dataAccessLibrary,
  }),
  '@repo/moderation-data-access': Object.freeze({
    'ci:lint': dataAccessLibrary,
    'ci:typecheck': dataAccessLibrary,
    'ci:test': dataAccessLibrary,
  }),
  '@repo/safety-data-access': Object.freeze({
    'ci:lint': dataAccessLibrary,
    'ci:typecheck': dataAccessLibrary,
    'ci:test': dataAccessLibrary,
  }),
  '@repo/matching-data-access': Object.freeze({
    'ci:lint': dataAccessLibrary,
    'ci:typecheck': dataAccessLibrary,
    'ci:test': dataAccessLibrary,
  }),
  '@repo/account-data-access': Object.freeze({
    'ci:lint': dataAccessLibrary,
    'ci:typecheck': dataAccessLibrary,
    'ci:test': dataAccessLibrary,
  }),
  // The database lint is type-aware: it reads the Prisma client that TypedSQL generation writes from the migrated schema.
  '@repo/database': Object.freeze({
    'ci:lint': target('db', { schema: true, prepare: 'database' }),
  }),
  // The infra package lints and typechecks the TypeScript contract specs of the components; each component's Nx project
  // runs its own Vitest project (infra/vitest.config.ts), and the tooling component also runs the infrastructure checks.
  infra: Object.freeze({
    'ci:lint': libraryStatic,
    'ci:typecheck': libraryStatic,
  }),
  'infra-user-host': Object.freeze({ 'ci:test': libraryStatic }),
  'infra-backoffice-host': Object.freeze({ 'ci:test': libraryStatic }),
  'infra-observability': Object.freeze({ 'ci:test': libraryStatic }),
  'infra-aws': Object.freeze({ 'ci:test': libraryStatic }),
  'infra-database': Object.freeze({ 'ci:test': libraryStatic }),
  'infra-rehearsal': Object.freeze({ 'ci:test': libraryStatic }),
  'infra-release': Object.freeze({ 'ci:test': libraryStatic }),
  'infra-load-test': Object.freeze({ 'ci:test': libraryStatic }),
  'infra-tooling': Object.freeze({
    'ci:test': libraryStatic,
    'ci:check:static': target('static'),
    'ci:check:runtime': target('container', { install: 'none' }),
  }),
  // The repository policy target: the CI pipeline tests, the agent test that reads every tracked path, and formatting.
  'ci-tooling': Object.freeze({
    'ci:test': governance,
    'ci:format': governance,
  }),
  'repo-contracts': Object.freeze({ 'ci:test': governance }),
  'ops-tooling': Object.freeze({ 'ci:test': governance }),
  'repo-artifacts': Object.freeze({ 'ci:test': governance }),
  'repo-git': Object.freeze({ 'ci:test': governance }),
  // The agent workflow tests import no installed package (scripts/ci/agents/project.json; the agent workflow lane owns its
  // inputs).
  'agent-workflow': Object.freeze({ 'ci:test': target('governance', { install: 'none' }) }),
});

// The Nx projects that run nothing in CI themselves: configuration packages that their dependents' targets read.
export const PROJECTS_WITHOUT_CI_TARGETS = Object.freeze(['@repo/eslint-config', '@repo/tsconfig']);

// Every CI target name, the `-t` list of the plan's Nx calls.
export const CI_TARGET_NAMES = Object.freeze(
  [...new Set(Object.values(CI_TARGETS).flatMap((targets) => Object.keys(targets)))].sort(),
);

export function ciTasks() {
  return Object.entries(CI_TARGETS)
    .flatMap(([project, targets]) => Object.keys(targets).map((name) => `${project}:${name}`))
    .sort();
}

export function isCiTask(project, name) {
  return Object.hasOwn(CI_TARGETS, project) && Object.hasOwn(CI_TARGETS[project], name);
}
