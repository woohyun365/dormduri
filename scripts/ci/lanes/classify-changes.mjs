import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { affectedLogLine, affectedProjects, lanesForProjects } from './affected-projects.mjs';

const ALL_PRODUCT_LANES = {
  web: true,
  api: true,
  backoffice: true,
  shared: true,
  e2e: true,
  storybook: true,
  infra: true,
  repoPolicy: true,
  agentWorkflow: true,
};

const ROOT_TOOLCHAIN_PATHS = new Set([
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  '.node-version',
  '.lintstagedrc.mjs',
]);

// Paths that change every lane's inputs. Any other path that selects every lane is a classification gap
// (scripts/ci/lanes/classify-changes.test.mjs checks the tracked tree against this list).
const INTENDED_FAN_OUT_PREFIXES = [
  'packages/eslint-config/',
  'packages/tsconfig/',
  '.github/actions/',
];
const INTENDED_FAN_OUT_PATHS = new Set([
  ...ROOT_TOOLCHAIN_PATHS,
  'nx.json',
  '.github/workflows/ci.yml',
]);

// The CD common step actions run only inside the CD workflows, so they select the CD workflow lanes instead of every lane.
const CD_ACTION = /^\.github\/actions\/cd-[a-z-]+\//u;

export function isIntendedFanOut(rawPath) {
  const path = normalizePath(rawPath);
  return (
    INTENDED_FAN_OUT_PATHS.has(path) ||
    (INTENDED_FAN_OUT_PREFIXES.some((prefix) => path.startsWith(prefix)) && !CD_ACTION.test(path))
  );
}

// Intended fan-out paths whose product lanes the Nx project graph decides: the lockfile (nx.json
// projectsAffectedByDependencyUpdates "auto" marks only the projects whose resolved dependencies changed) and the two
// configuration packages, whose dependents Nx marks. They still select every other lane.
const NX_PRODUCT_LANE_FAN_OUT = new Set(['pnpm-lock.yaml']);
const NX_PRODUCT_LANE_FAN_OUT_PREFIXES = ['packages/eslint-config/', 'packages/tsconfig/'];

function isNxProductLaneFanOut(path) {
  return (
    NX_PRODUCT_LANE_FAN_OUT.has(path) ||
    NX_PRODUCT_LANE_FAN_OUT_PREFIXES.some((prefix) => path.startsWith(prefix))
  );
}

const STORYBOOK_PATTERN =
  /(^|\/)(?:\.storybook|stories|__stories__)(\/|$)|\.stories\.[cm]?[jt]sx?$/;
// Web sources that the Storybook story check renders (token sources and the new screen layer, the test-only
// legal seed source the Legal stories read with the API seed files it imports, plus the globals.css entry that
// imports the generated token CSS, the PostCSS config that runs Tailwind and the React Compiler config that
// .storybook/main.ts imports for the Storybook build) and that check's own config and specs.
const STORYBOOK_CHECK_PREFIXES = [
  'apps/web/src/styles/',
  'apps/web/src/screens/',
  'apps/web/src/legal/test-support/',
  'apps/web/e2e/storybook/',
];
const STORYBOOK_CHECK_PATHS = new Set([
  'apps/web/playwright.storybook.config.ts',
  'apps/web/src/app/globals.css',
  'apps/web/postcss.config.mjs',
  'apps/web/react-compiler.config.ts',
]);

// Web route files, app-root metadata files and public files decide which paths the Web stage ingress sends to Web and
// which it answers with the coming-soon page (scripts/infra/user-host/web-routes.mjs), so they also select the infra lane
// that checks the ingress against the Web routes.
const WEB_ROUTE_FILE = /^apps\/web\/src\/app\/(?:.+\/)?(?:page|route)\.(?:tsx?|jsx?|mdx?)$/u;
const WEB_APP_METADATA_FILE =
  /^apps\/web\/src\/app\/(?:robots|sitemap|manifest|favicon|icon\d*|apple-icon\d*|opengraph-image\d*|twitter-image\d*)\.[^/]+$/u;

const WEB_ENV_COMPOSE_FILES = new Set([
  'infra/deploy/user/compose.yml',
  'infra/rehearsal/compose.web.yml',
]);
// The Playwright configs that scripts/ci/contracts/workflow-command-boundary.test.mjs reads (the browser jobs install only
// the headless shell these configs run, and the e2e job timeout must exceed the e2e CI globalTimeout), so a change to one
// of them also runs the repo-policy lane that holds that test. classify-changes.test.mjs checks the set against the tracked
// Playwright configs.
export const REPO_POLICY_PLAYWRIGHT_CONFIGS = new Set([
  'apps/backoffice-web/playwright.config.ts',
  'apps/backoffice-web/playwright.storybook.config.ts',
  'apps/web/playwright.config.ts',
  'apps/web/playwright.storybook.config.ts',
  'e2e/playwright.config.ts',
]);
// The Web's test-only seed source, which reads the API legal seed files below.
const WEB_TEST_SEED_SOURCE = 'apps/web/src/legal/test-support/legal-seed-source.mjs';
// API legal seed files that Web tests, stories and the Playwright fixture read through the test-only seed source
// (apps/web/src/legal/test-support/legal-seed-source.mjs). The Web keeps no copy of the
// legal text, so a change to one of them alone also runs the web lane. classify-changes.test.mjs derives the list from
// that file's imports.
export const WEB_TEST_API_SEED_FILES = Object.freeze([
  'apps/api/prisma/seed-data/reference/legal-document-seed-data.js',
  'apps/api/prisma/seed-data/reference/legal/privacy-policy-first-revision.draft.json',
  'apps/api/prisma/seed-data/reference/legal/privacy-policy-historical-2026-06-22.json',
  'apps/api/prisma/seed-data/reference/legal/terms-of-service-first-revision.draft.json',
  'apps/api/prisma/seed-data/reference/legal/version-seed-rows.json',
]);
const WEB_PUBLIC_FILE = /^apps\/web\/public\/(?!\.gitkeep$).+/u;
// Web sources that the Web stage ingress static pages copy (the Landing dark palette tokens, the BrandLogo lettering, the
// bear mark and the 404 tab title). scripts/infra/user-host/static-pages.test.mjs checks the copies against them, so a
// change to one also selects the infra lane. classify-changes.test.mjs derives the list from that test and its record
// (scripts/infra/user-host/static-page-sources.json).
export const STATIC_PAGE_WEB_SOURCES = Object.freeze([
  'apps/web/src/screens/not-found/model/notFoundCopy.ts',
  'apps/web/src/screens/ui/brand/BrandLogo.tsx',
  'apps/web/src/screens/ui/brand/art/logo-mark.png',
  'apps/web/src/styles/tokens/tokens.generated.css',
]);

export function isUserHostIngressInput(path) {
  return (
    WEB_ROUTE_FILE.test(path) ||
    WEB_APP_METADATA_FILE.test(path) ||
    WEB_PUBLIC_FILE.test(path) ||
    STATIC_PAGE_WEB_SOURCES.includes(path)
  );
}

function isStorybookInput(path) {
  return (
    STORYBOOK_PATTERN.test(path) ||
    STORYBOOK_CHECK_PATHS.has(path) ||
    STORYBOOK_CHECK_PREFIXES.some((prefix) => path.startsWith(prefix))
  );
}
// Repository scripts that lane jobs run or import (workflow steps, pnpm scripts, the web image build) or that files
// of a lane package import or read. A change re-runs those lanes; classify-changes.test.mjs derives the set from the
// workflows, package scripts, package files and imports.
const LANE_SCRIPT_PATHS = new Map([
  ['scripts/artifacts/paths.mjs', ['api']],
  ['scripts/artifacts/workspace-layout.mjs', ['api']],
  ['scripts/artifacts/workspace-layout.core.json', ['api']],
  ['scripts/artifacts/workspace-layout.knu.json', ['api']],
  ['scripts/ci/product/prepare-next-standalone.mjs', ['web']],
  ['scripts/ci/lanes/repo-policy-test-files.mjs', ['infra']],
  ['scripts/ci/lanes/run-timed-command.mjs', ['web', 'api', 'backoffice', 'e2e', 'storybook']],
  ['scripts/ci/lanes/project-graph-boundary.mjs', ['e2e', 'infra']],
  ['scripts/ci/lanes/affected-projects.mjs', ['e2e', 'infra']],
  ['scripts/infra/check/docker-workspace-packages.mjs', ['e2e', 'infra']],
  ['scripts/infra/compose/profile.mjs', ['api']],
  ['scripts/observability/production/environment.mjs', ['api']],
  ['scripts/observability/sentry/check-build.mjs', ['web']],
]);

// API test files: JS and TS files under apps/api/test (specs, helpers, the stress harness) and API spec or test files
// elsewhere in apps/api. A change to one also runs the repo-policy lane, whose classify-changes.test.mjs checks the
// repository files these tests read against API_TEST_REPOSITORY_INPUTS in the same pull request.
export function isApiTestFile(path) {
  return (
    path.startsWith('apps/api/') &&
    /\.[cm]?[jt]sx?$/u.test(path) &&
    (path.startsWith('apps/api/test/') || /\.(?:spec|test)\.[cm]?[jt]sx?$/u.test(path))
  );
}

// Repository files outside the API lane rules that API tests read: files they name by repository path or by a file name
// joined to a directory they name, the local link targets of the documents named by a test that checks markdown links,
// and directories they list or hand over whole (git ls-files, readdir, a compose project directory) as prefixes. A
// change to one also runs the API lane. classify-changes.test.mjs derives these reads from the path literals of the API
// test files and checks the list in both directions.
export const API_TEST_REPOSITORY_INPUTS = {
  files: [
    'docs/architecture/backend/runtime-composition-and-process-state.md',
    'docs/architecture/platform/production-runtime-topology.md',
    'docs/policies/README.md',
    'docs/policies/matching-lifecycle.md',
    'docs/policies/production-runtime-safety.md',
    'docs/policies/season-lifecycle.md',
    'docs/runbooks/observability/api-stress-release-runbook.md',
    'infra/aws/secrets-manager-checklist.md',
    'infra/rehearsal/compose.api.runtime.yml',
    'infra/rehearsal/compose.api.yml',
    'infra/runbooks/release/components/api-secrets-manager/evidence.md',
    'infra/runbooks/release/components/api-secrets-manager/readiness.md',
    'infra/runbooks/release/components/lightsail-runtime/evidence.md',
    'infra/runbooks/release/components/lightsail-runtime/readiness.md',
    'infra/runbooks/release/production-release-evidence.md',
  ],
  prefixes: ['infra/deploy/', 'infra/observability/'],
};

function isApiTestRepositoryInput(path) {
  return (
    API_TEST_REPOSITORY_INPUTS.files.includes(path) ||
    API_TEST_REPOSITORY_INPUTS.prefixes.some((prefix) => path.startsWith(prefix))
  );
}

// Repository files outside the infra lane rules that the infra contract project (infra/contract-tests) reads, found the
// same way as the API test inputs: a change to one also runs the infra lane, whose static gate runs those contracts.
// classify-changes.test.mjs derives these reads from the path literals of the contract test files and checks the list
// in both directions.
export const INFRA_CONTRACT_REPOSITORY_INPUTS = {
  files: [
    'apps/api/package.json',
    'apps/api/test/stress/docker/compose.stress.yml',
    'apps/api/test/stress/evidence/renderers/report-template.md',
    'apps/api/tsconfig.build.json',
    'docs/README.md',
    'docs/architecture/decisions/security-privacy.md',
    'docs/architecture/frontend/web-observability.md',
    'docs/architecture/platform/observability-topology.md',
    'docs/architecture/platform/production-runtime-topology.md',
    'docs/deploy/README.md',
    'docs/deploy/production-environment.md',
    'docs/deploy/server-costs.md',
    'docs/policies/account-authentication.md',
    'docs/policies/data-retention.md',
    'docs/policies/legal-basis.md',
    'docs/policies/operational-observability.md',
    'docs/policies/production-runtime-safety.md',
    'docs/runbooks/README.md',
    'docs/runbooks/legal-publication.md',
    'docs/runbooks/observability/api-stress-release-runbook.md',
    'docs/runbooks/season-operation.md',
  ],
  prefixes: [
    '.github/',
    'packages/database/prisma/migrations/',
    'packages/database/prisma/role-grants/',
  ],
};

function isInfraContractRepositoryInput(path) {
  return (
    INFRA_CONTRACT_REPOSITORY_INPUTS.files.includes(path) ||
    INFRA_CONTRACT_REPOSITORY_INPUTS.prefixes.some((prefix) => path.startsWith(prefix))
  );
}

// Product files that agent workflow tests read (measured by tracing the agent suite's file reads). A change to one
// re-runs the agent workflow lane next to its product lane. classify-changes.test.mjs checks that every product file
// the agent tests or their fixtures name, or that a development document links, is listed here.
export const AGENT_TEST_PRODUCT_INPUTS = {
  files: [
    'apps/api/prisma/seeds/reference/README.md',
    'apps/api/src/auth/README.md',
    'apps/api/src/auth/access/authenticated-user.guard.ts',
    'apps/api/src/auth/adapters/email/ses-email-sender.service.ts',
    'apps/api/src/auth/auth.module.ts',
    'apps/api/src/auth/mail/auth-mail-dispatcher.service.ts',
    'apps/api/src/health/README.md',
    'apps/api/src/health/health.controller.spec.ts',
    'apps/api/src/legal/contracts/legal-public-api.spec.ts',
    'apps/api/src/legal/legal.controller.ts',
    'apps/api/src/matches/README.md',
    'apps/api/src/notices/README.md',
    'apps/api/src/platform/database/README.md',
    'apps/api/src/platform/database/prisma.service.ts',
    'apps/api/src/platform/domain-context/README.md',
    'apps/api/src/platform/http/README.md',
    'apps/api/src/platform/http/api-error.ts',
    'apps/api/src/platform/observability/README.md',
    'apps/api/src/platform/observability/logging/log-redaction.policy.ts',
    'apps/api/src/platform/runtime/bootstrap/prepare-runtime-environment.ts',
    'apps/api/src/seasons/operations/season-operations.repository.ts',
    'apps/api/src/users/users.controller.ts',
    'apps/api/test/README.md',
    'apps/api/test/architecture/domain-context/domain-context-route-matrix.spec.ts',
    'apps/api/test/architecture/domains/notices-boundary.spec.ts',
    'apps/api/test/architecture/security/auth-access-route-matrix.spec.ts',
    'apps/api/test/architecture/testing/api-acid-coverage.spec.ts',
    'apps/api/test/integration/notifications/notifications.integration.spec.ts',
    'apps/api/test/operations/database/updated-at-ownership.spec.ts',
    'apps/api/test/stress/README.md',
    'apps/backoffice-web/README.md',
    'apps/backoffice-web/src/app/api/bff-route-table.test.ts',
    'apps/backoffice-web/src/app/error.tsx',
    'apps/backoffice-web/src/bff/mutation-route.ts',
    'apps/backoffice-web/src/bff/request-guard.ts',
    'apps/backoffice-web/src/bff/upstream.ts',
    'apps/backoffice-web/src/client/bff-client.ts',
    'apps/backoffice-web/src/proxy.ts',
    'apps/backoffice-web/src/ui/README.md',
    'apps/backoffice-web/test/architecture/presentation-lint.spec.ts',
    'apps/web/.storybook/preview.tsx',
    'apps/web/e2e/legal.spec.ts',
    'apps/web/playwright.config.ts',
    'apps/web/src/app/api/__tests__/matches-bff-routes.test.ts',
    'apps/web/src/app/api/_bff/forward.ts',
    'apps/web/src/app/api/_bff/security.ts',
    'apps/web/src/app/api/auth/__tests__/login-route.test.ts',
    'apps/web/src/app/api/legal/documents/active-bundle/route.ts',
    'apps/web/src/app/api/matches/requests/route.ts',
    'apps/web/src/app/globals.css',
    'apps/web/src/app/layout.tsx',
    'apps/web/src/app/main/layout.tsx',
    'apps/web/src/auth/README.md',
    'apps/web/src/auth/bff/auth-cookies.ts',
    'apps/web/src/auth/bff/auth-request-guard.ts',
    'apps/web/src/auth/model/__tests__/authSharedValidation.contract.test.ts',
    'apps/web/src/components/ui/Button.tsx',
    'apps/web/src/components/ui/Chip.tsx',
    'apps/web/src/legal/README.md',
    'apps/web/src/legal/test-support/legal-seed-documents.ts',
    'apps/web/src/main/README.md',
    'apps/web/src/main/hooks/__tests__/useMainProfileState.dom.test.ts',
    'apps/web/src/main/hooks/useMainProfileState.ts',
    'apps/web/src/main/model/mainRoutes.ts',
    'apps/web/src/main/routes/HomeRoute.tsx',
    'apps/web/src/main/routes/ProfileRoute.tsx',
    'apps/web/src/main/runtime/MainRuntime.test.tsx',
    'apps/web/src/main/tabs/home/__tests__/HomeDashboardLayout.test.tsx',
    'apps/web/src/main/tabs/home/__tests__/HomeResponsiveOverlay.test.tsx',
    'apps/web/src/main/tabs/home/overlays/HomeResponsiveDialog.tsx',
    'apps/web/src/main/tabs/home/sections/primary/PrimaryWithdrawalSheet.tsx',
    'apps/web/src/main/tabs/matching/README.md',
    'apps/web/src/main/tabs/matching/api/matching.api.ts',
    'apps/web/src/main/tabs/profile/ProfileCompatibility.tsx',
    'apps/web/src/main/tabs/roommate-list/RoommateListTab.tsx',
    'apps/web/src/main/tabs/roommate-list/components/__tests__/RoommateSummaryCard.test.tsx',
    'apps/web/src/main/tabs/roommate-list/hooks/__tests__/useRoommateBookmarkList.test.tsx',
    'apps/web/src/main/tabs/roommate-list/hooks/useDesktopRoommateLayout.ts',
    'apps/web/src/screens/README.md',
    'apps/web/src/screens/legal/LegalDocumentScreen.test.tsx',
    'apps/web/src/screens/legal/LegalDocumentScreen.tsx',
    'apps/web/src/screens/legal/components/DocumentActions.tsx',
    'apps/web/src/screens/legal/model/legalDocumentModel.ts',
    'apps/web/src/screens/legal/model/legalScreenCopy.ts',
    'apps/web/src/screens/ui/controls/BackButton.tsx',
    'apps/web/src/styles/knu.css',
    'apps/web/src/styles/tokens/README.md',
    'apps/web/test/architecture/presentation-lint.spec.ts',
    'packages/database/prisma/schema.prisma',
    'packages/shared/src/backoffice/legal/contract.ts',
    'packages/shared/src/chat/request.ts',
    'packages/shared/src/match/contract/summary.ts',
  ],
  prefixes: ['apps/web/src/main/tabs/home/sections/activity/dialogs/'],
};

function isAgentTestProductInput(path) {
  return (
    AGENT_TEST_PRODUCT_INPUTS.files.includes(path) ||
    AGENT_TEST_PRODUCT_INPUTS.prefixes.some((prefix) => path.startsWith(prefix))
  );
}

// Surfaces checked by the repo-policy lane. Agent workflow paths (host configuration, agent scripts, tests and
// instructions) and repository support files select no product lane unless a rule above adds one (lane scripts, files
// that API tests read).
export const REPO_POLICY_PREFIXES = [
  'docs/',
  'scripts/agents/',
  'scripts/ci/',
  'scripts/dependencies/',
  'scripts/git/',
  'scripts/github/',
  'scripts/security/',
  '.agents/',
  '.claude/',
  '.codex/',
  '.github/ISSUE_TEMPLATE/',
  '.husky/',
  '.vscode/',
  '.artifacts/',
  '.plans/',
];
export const REPO_POLICY_PATHS = new Set([
  'AGENTS.md',
  'CLAUDE.md',
  'CONTRIBUTING.md',
  'README.md',
  'SERVICE.md',
  'renovate.json',
  'scripts/README.md',
  'scripts/htyc.mjs',
  '.editorconfig',
  '.gitignore',
  '.prettierignore',
  '.prettierrc',
]);

function normalizePath(path) {
  return path.replaceAll('\\', '/').replace(/^\.\//, '');
}

function emptyClassification() {
  return {
    web: false,
    api: false,
    backoffice: false,
    shared: false,
    e2e: false,
    storybook: false,
    infra: false,
    repoPolicy: false,
    agentWorkflow: false,
  };
}

function markAll(result) {
  Object.assign(result, ALL_PRODUCT_LANES);
}

// The lanes of the app, package and e2e projects, which the Nx project graph selects for project paths. The infra lane
// is also a surface lane: its rules below stay, and the infra contract project adds to it.
export const NX_PRODUCT_LANES = Object.freeze(['web', 'api', 'backoffice', 'shared', 'e2e']);

function markAllButProductLanes(result) {
  for (const lane of Object.keys(ALL_PRODUCT_LANES))
    if (!NX_PRODUCT_LANES.includes(lane)) result[lane] = true;
}

export function classifyChanges(paths) {
  const result = emptyClassification();

  if (paths.length === 0) {
    result.repoPolicy = true;
    result.agentWorkflow = true;
    return result;
  }

  for (const rawPath of paths) {
    const path = normalizePath(rawPath);
    let matched = false;

    // Project paths (apps, packages, e2e): the Nx project graph selects their product lanes (scripts/ci/lanes/
    // affected-projects.mjs, project and dependents). The rules here add only the other lanes a project file feeds.
    if (path.startsWith('apps/web/')) {
      result.storybook ||= isStorybookInput(path);
      result.infra ||= isUserHostIngressInput(path);
      // classify-changes.test.mjs derives WEB_TEST_API_SEED_FILES from this seed source's imports.
      result.repoPolicy ||= path === WEB_TEST_SEED_SOURCE;
      matched = true;
    }

    if (path.startsWith('apps/api/')) {
      result.repoPolicy ||= isApiTestFile(path);
      result.web ||= WEB_TEST_API_SEED_FILES.includes(path);
      result.storybook ||= WEB_TEST_API_SEED_FILES.includes(path);
      matched = true;
    }

    if (path.startsWith('apps/backoffice-api/') || path.startsWith('apps/backoffice-web/')) {
      matched = true;
    }

    // The cross-app e2e workspace (e2e/README.md) is the e2e project. classify-changes.test.mjs reads its tsconfig's
    // mappings (every app path the workspace imports must be a dependency of the e2e project), so a change to it also
    // runs that test.
    if (path.startsWith('e2e/')) {
      result.repoPolicy ||= path === 'e2e/tsconfig.json';
      matched = true;
    }

    result.repoPolicy ||= REPO_POLICY_PLAYWRIGHT_CONFIGS.has(path);

    if (
      path.startsWith('packages/shared/') ||
      path.startsWith('packages/legal/') ||
      path.startsWith('packages/database/')
    ) {
      matched = true;
    }

    // Only adds the API lane: the path's own rule below still selects its lanes and marks it as matched.
    if (isApiTestRepositoryInput(path)) {
      result.api = true;
    }

    if (isNxProductLaneFanOut(path)) {
      markAllButProductLanes(result);
      matched = true;
    } else if (isIntendedFanOut(path)) {
      markAll(result);
      matched = true;
    }

    // Repository files that the infra contract project (infra/contract-tests) reads outside the infra rules below.
    if (isInfraContractRepositoryInput(path)) {
      result.infra = true;
    }

    if (
      path.startsWith('infra/') ||
      path.startsWith('scripts/artifacts/') ||
      path.startsWith('scripts/infra/') ||
      path.startsWith('scripts/observability/')
    ) {
      result.infra = true;
      result.repoPolicy = true;
      if (
        path.startsWith('infra/db/') ||
        path.startsWith('infra/deploy/api/') ||
        path.startsWith('infra/rehearsal/nginx/') ||
        path === 'infra/rehearsal/compose.api.yml' ||
        path.startsWith('infra/deploy/scripts/')
      ) {
        result.api = true;
      }
      // The Web env projection test (apps/web/src/config/env.deployment.test.ts) reads these compose files, so a change
      // to them alone must still run the web lane.
      if (path.startsWith('infra/deploy/web/') || WEB_ENV_COMPOSE_FILES.has(path)) {
        result.web = true;
      }
      matched = true;
    }

    for (const lane of LANE_SCRIPT_PATHS.get(path) ?? []) {
      result[lane] = true;
      result.repoPolicy = true;
      matched = true;
    }

    if (path === 'docker-compose.dev.yml' || path === '.dockerignore') {
      result.infra = true;
      result.api = true;
      result.repoPolicy = true;
      matched = true;
    }

    if (
      REPO_POLICY_PREFIXES.some((prefix) => path.startsWith(prefix)) ||
      REPO_POLICY_PATHS.has(path) ||
      (path.startsWith('.github/') && path.endsWith('.md'))
    ) {
      result.repoPolicy = true;
      matched = true;
    }

    if (path === '.github/workflows/api-ci.yml') {
      result.api = true;
      result.repoPolicy = true;
      matched = true;
    }

    if (path === '.github/workflows/backoffice-ci.yml') {
      result.backoffice = true;
      result.repoPolicy = true;
      matched = true;
    }

    if (path === '.github/workflows/web-ci.yml') {
      result.web = true;
      result.repoPolicy = true;
      matched = true;
    }

    if (path === '.github/workflows/infra-ci.yml') {
      result.infra = true;
      result.repoPolicy = true;
      matched = true;
    }

    // The cache-warm workflow runs only from dev pushes and saves the caches that lane jobs restore. Its workflow and cache
    // contract tests run in the repo-policy lane.
    if (path === '.github/workflows/cache-warm.yml') {
      result.repoPolicy = true;
      matched = true;
    }

    // The deploy workflow, the Web CD, API CD and Backoffice CD it calls, their common step actions and the daily TLS check
    // run only from main or a schedule. A change to them is checked by the infra lane (deploy plan, user-host and
    // backoffice-host scripts they call and their contract tests) and the repo-policy lane (workflow trust tests).
    if (
      path === '.github/workflows/deploy.yml' ||
      path === '.github/workflows/web-cd.yml' ||
      path === '.github/workflows/api-cd.yml' ||
      path === '.github/workflows/backoffice-cd.yml' ||
      CD_ACTION.test(path) ||
      path === '.github/workflows/web-tls-check.yml'
    ) {
      result.infra = true;
      result.repoPolicy = true;
      matched = true;
    }

    if (path.startsWith('.github/') && !matched) {
      markAll(result);
      matched = true;
    }

    if (!matched) {
      markAll(result);
    }

    if (isAgentTestProductInput(path)) {
      result.agentWorkflow = true;
    }
  }

  // Agent workflow tests read the agent surface, documentation and repository support files, the same inputs that
  // select the repo-policy lane, so every repo-policy change also runs them.
  result.agentWorkflow ||= result.repoPolicy;
  return result;
}

// Adds the lanes of the projects Nx marked as affected to the path-rule lanes. Only the product lanes and the infra lane
// come from projects; the policy, agent workflow and Storybook lanes stay as the path rules chose them.
export function withProjectLanes(classification, projectLanes) {
  const result = { ...classification };
  for (const [lane, selected] of Object.entries(projectLanes)) result[lane] ||= selected;
  return result;
}

// The CI lanes for the changed paths and a known Nx affected result. Null (a failed Nx run) and a project without a lane
// keep every lane, as CI does.
export function classifyWithProjects(changedPaths, projects) {
  if (projects === null) return { ...ALL_PRODUCT_LANES };
  try {
    return withProjectLanes(classifyChanges(changedPaths), lanesForProjects(projects));
  } catch {
    return { ...ALL_PRODUCT_LANES };
  }
}

// The lanes CI selects for a comparison: the path rules for the changed paths plus the lanes of the Nx affected
// projects. A failed Nx run keeps every lane (fail-open), as a failed classification does. Head omitted compares the base
// with the working tree, including uncommitted and untracked files (branch readiness).
export function classifyComparison({
  base,
  head,
  changedPaths,
  cwd = process.cwd(),
  affected = affectedProjects,
}) {
  const classification = classifyChanges(changedPaths);
  try {
    const projects = affected({ base, head, cwd });
    return {
      classification: withProjectLanes(classification, lanesForProjects(projects)),
      affectedProjects: projects,
      affectedFailed: false,
      affectedError: null,
    };
  } catch (caught) {
    return {
      classification: { ...ALL_PRODUCT_LANES },
      affectedProjects: null,
      affectedFailed: true,
      affectedError: caught instanceof Error ? caught.message : String(caught),
    };
  }
}

// Files that change how Prettier formats or which files it checks, matched at any depth: Prettier and EditorConfig
// resolve configuration upward from each file, Prettier reads .gitignore and .prettierignore by default, Git applies
// .gitattributes (line endings) to every checked-out file, package.json may carry a `prettier` key, and the lockfile
// and workspace catalog pin the Prettier version. A change to any of them re-checks the whole tree.
const FORMATTING_CONFIG_PATTERN =
  /(?:^|\/)(?:\.prettierrc(?:\.[^/]+)?|prettier\.config\.[cm]?[jt]s|\.prettierignore|\.gitignore|\.gitattributes|\.editorconfig|package\.json|package\.yaml|pnpm-lock\.yaml|pnpm-workspace\.yaml)$/u;
// Above this many changed paths a full check costs about the same and keeps the job output small.
export const FORMATTING_CHANGED_PATH_LIMIT = 500;

// A path no lane rule knows may be a new formatting input (a Prettier plugin, a checkout attribute file), so it keeps
// the full check just as it keeps every lane.
function isUnknownPath(path) {
  return !isIntendedFanOut(path) && Object.values(classifyChanges([path])).every(Boolean);
}

export function formattingScope(paths) {
  if (paths.length === 0 || paths.length > FORMATTING_CHANGED_PATH_LIMIT) {
    return 'full';
  }
  return paths.some((rawPath) => {
    const path = normalizePath(rawPath);
    return FORMATTING_CONFIG_PATTERN.test(path) || isUnknownPath(path);
  })
    ? 'full'
    : 'changed';
}

function runGit(args, cwd) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function isSha(value) {
  return typeof value === 'string' && /^[0-9a-f]{7,40}$/i.test(value) && !/^0+$/.test(value);
}

function verifyCommit(candidate, cwd) {
  if (!candidate) {
    return null;
  }

  try {
    const resolved = runGit(['rev-parse', '--verify', `${candidate}^{commit}`], cwd);
    return isSha(resolved) ? resolved : null;
  } catch {
    return null;
  }
}

export function eventComparisonHints({ eventName, event, githubSha }) {
  if (eventName === 'pull_request' || eventName === 'pull_request_target') {
    return {
      base: event.pull_request?.base?.sha,
      head: event.pull_request?.head?.sha ?? githubSha,
      baseRef: event.pull_request?.base?.ref,
    };
  }

  if (eventName === 'push') {
    return {
      base: event.before,
      head: event.after ?? githubSha,
      baseRef: event.repository?.default_branch,
    };
  }

  return {
    base: undefined,
    head: githubSha,
    baseRef: event.repository?.default_branch,
  };
}

export function resolveComparison({ eventName, event, githubSha, cwd = process.cwd() }) {
  const hints = eventComparisonHints({ eventName, event, githubSha });
  const head = verifyCommit(hints.head, cwd) ?? verifyCommit('HEAD', cwd);

  if (!head) {
    throw new Error('변경 비교에 사용할 HEAD commit을 확인하지 못했습니다.');
  }

  const directBase = verifyCommit(hints.base, cwd);
  if (directBase && directBase !== head) {
    return { base: directBase, head, strategy: 'event-sha' };
  }

  for (const reference of [hints.baseRef ? `origin/${hints.baseRef}` : null, hints.baseRef]) {
    const verifiedReference = verifyCommit(reference, cwd);
    if (!verifiedReference || verifiedReference === head) {
      continue;
    }

    try {
      const base = runGit(['merge-base', verifiedReference, head], cwd);
      if (isSha(base) && base !== head) {
        return { base, head, strategy: 'merge-base' };
      }
    } catch {
      // Try the next bounded fallback.
    }
  }

  const parent = verifyCommit(`${head}^`, cwd);
  if (parent) {
    return { base: parent, head, strategy: 'head-parent' };
  }

  const emptyTree = runGit(['hash-object', '-t', 'tree', '/dev/null'], cwd);
  return { base: emptyTree, head, strategy: 'empty-tree' };
}

// --no-renames lists a rename as its deleted source and added destination, so both paths select their lanes
// regardless of the diff.renames setting.
export function changedPathsForComparison(comparison, cwd = process.cwd()) {
  const output = execFileSync(
    'git',
    [
      'diff',
      '--name-only',
      '--no-renames',
      '--diff-filter=ACDMRTUXB',
      '-z',
      comparison.base,
      comparison.head,
    ],
    { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );

  return output.split('\0').filter(Boolean).map(normalizePath);
}

function readGithubEvent(eventPath) {
  if (!eventPath) {
    return {};
  }
  return JSON.parse(readFileSync(eventPath, 'utf8'));
}

function appendGithubOutputs(path, values) {
  const output = Object.entries(values)
    .map(([key, value]) => `${key}=${typeof value === 'string' ? value : JSON.stringify(value)}`)
    .join('\n');
  appendFileSync(path, `${output}\n`);
}

export function summarizeChangedPaths(changedPaths, limit = 100) {
  const sample = changedPaths.slice(0, limit);
  return {
    changed_path_count: changedPaths.length,
    changed_paths_json: JSON.stringify(sample),
    changed_paths_truncated: changedPaths.length > sample.length,
  };
}

export function classifyGithubEvent({
  eventName = process.env.GITHUB_EVENT_NAME,
  eventPath = process.env.GITHUB_EVENT_PATH,
  githubSha = process.env.GITHUB_SHA,
  githubOutput = process.env.GITHUB_OUTPUT,
  cwd = process.cwd(),
  affected = affectedProjects,
} = {}) {
  let comparison = null;
  let changedPaths = [];
  let classification = ALL_PRODUCT_LANES;
  let classificationFailed = false;
  let error = null;
  let projects = null;
  let affectedFailed = false;
  let affectedError = null;

  try {
    const event = readGithubEvent(eventPath);
    comparison = resolveComparison({ eventName, event, githubSha, cwd });
    changedPaths = changedPathsForComparison(comparison, cwd);
  } catch (caught) {
    classificationFailed = true;
    error = caught instanceof Error ? caught.message : String(caught);
  }

  if (!classificationFailed) {
    const combined = classifyComparison({
      base: comparison.base,
      head: comparison.head,
      changedPaths,
      cwd,
      affected,
    });
    classification = combined.classification;
    projects = combined.affectedProjects;
    affectedFailed = combined.affectedFailed;
    affectedError = combined.affectedError;
  }

  // Only a change list measured against the PR base or the pushed range can narrow the formatting check; a failure
  // or a fallback comparison (head parent, empty tree) keeps the full check.
  const precise =
    !classificationFailed && ['event-sha', 'merge-base'].includes(comparison?.strategy);
  const formatting = precise ? formattingScope(changedPaths) : 'full';
  const outputs = {
    ...classification,
    classification_failed: classificationFailed,
    affected_failed: affectedFailed,
    affected_projects_json: JSON.stringify(projects ?? []),
    formatting_scope: formatting,
    formatting_paths_json: JSON.stringify(formatting === 'changed' ? changedPaths : []),
    ...summarizeChangedPaths(changedPaths),
    comparison_base: comparison?.base ?? '',
    comparison_head: comparison?.head ?? '',
    comparison_strategy: comparison?.strategy ?? 'fail-open',
  };

  if (githubOutput) {
    appendGithubOutputs(githubOutput, outputs);
  }

  return {
    classification,
    classificationFailed,
    affectedProjects: projects,
    affectedFailed,
    affectedError,
    changedPaths,
    comparison,
    formattingScope: formatting,
    error,
  };
}

const isDirectExecution =
  process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isDirectExecution) {
  const result = classifyGithubEvent();
  // One line the Actions performance collector reads back (affected-projects.mjs parseAffectedLogLine).
  process.stdout.write(
    `${affectedLogLine(result.affectedFailed || result.classificationFailed ? null : result.affectedProjects)}\n`,
  );
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}
