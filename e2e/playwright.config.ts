import { defineConfig, devices, type PlaywrightTestConfig } from '@playwright/test';
import { E2E_LEGAL_LAST_SUCCESS_DIR } from './support/legal-last-success';
import {
  BACKOFFICE_API_PORT,
  BACKOFFICE_WEB_URL,
  USER_API_PORT,
  USER_WEB_URL,
} from './support/ports';

/**
 * Journeys across the apps (README): the user Web and API and the backoffice Web and API on one disposable schema.
 * The global setup creates the schema, seeds it and starts the two APIs; the two Web servers are the webServer below.
 * One worker: the specs reseed the shared schema between steps.
 */
const authStatePath = 'playwright/.auth/main-home.json';
// The whole directory name, so another `ops` in the checkout path does not match.
const OPS_DIR = /\/e2e\/ops\//;
const OPS_NOTICES = /\/e2e\/ops\/notices\.spec\.ts$/;

type E2eProject = NonNullable<PlaywrightTestConfig['projects']>[number];
// CI runs one part per row (scripts/ci/lanes/ci-plan.mjs) with its name in DORMDURI_E2E_PART. Without the variable every
// project runs. Each part has its own schema and servers, so only the order inside a part matters.
const E2E_PARTS: Readonly<Record<string, readonly string[]>> = {
  member: ['setup', 'desktop-chromium', 'mobile-chromium'],
  operations: ['cross-app-chromium', 'ops-setup', 'ops-journey-chromium', 'ops-notices-chromium'],
};
/** The projects of a part, each with its dependencies inside the part. A project outside the parts would run in no row. */
function partProjects(projects: E2eProject[], part: string | undefined): E2eProject[] {
  const listed = Object.values(E2E_PARTS).flat();
  const names = projects.map((project) => project.name ?? '');
  const misplaced = [...new Set([...names, ...listed])].filter(
    (name) => !names.includes(name) || listed.filter((other) => other === name).length !== 1,
  );
  if (misplaced.length > 0)
    throw new Error(`e2e parts: each project belongs to one part: ${misplaced.join(', ')}`);
  if (part === undefined) return projects;
  const own = Object.hasOwn(E2E_PARTS, part) ? E2E_PARTS[part] : undefined;
  if (own === undefined) throw new Error(`e2e parts: unknown part "${part}"`);
  return projects
    .filter((project) => own.includes(project.name ?? ''))
    .map((project) =>
      project.dependencies
        ? { ...project, dependencies: project.dependencies.filter((name) => own.includes(name)) }
        : project,
    );
}

export default defineConfig({
  // The CI row check reads the parts from here (scripts/ci/lanes/ci-plan.test.mjs).
  metadata: { e2eParts: E2E_PARTS },
  testDir: '.',
  timeout: 45_000,
  expect: {
    timeout: 15_000,
  },
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  // Playwright: "Always set a global timeout in CI." A run past it stops itself and fails, so the job of each of the two
  // CI e2e rows still uploads the report and traces before its own timeout-minutes. The Auth journeys add about a minute
  // and a half to a run (three local runs of the whole config, 2026-12-15), so the bound has two minutes more than before
  // them.
  globalTimeout: process.env.CI ? 22 * 60_000 : undefined,
  workers: 1,
  globalSetup: './global-setup.ts',
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  outputDir: 'test-results',
  use: {
    baseURL: USER_WEB_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: partProjects(
    [
      {
        name: 'setup',
        testMatch: /setup\/.*\.setup\.ts/,
      },
      {
        name: 'desktop-chromium',
        dependencies: ['setup'],
        testIgnore: [/legal-publication\.spec\.ts/, OPS_DIR],
        use: { ...devices['Desktop Chrome'], storageState: authStatePath },
      },
      {
        name: 'mobile-chromium',
        dependencies: ['setup'],
        testIgnore: [/legal-publication\.spec\.ts/, OPS_DIR],
        use: { ...devices['Pixel 5'], storageState: authStatePath },
      },
      {
        // Publishing a version changes what legal.spec.ts reads (the privacy version list and its new version notice), so
        // the journey runs after the other projects.
        name: 'cross-app-chromium',
        dependencies: ['desktop-chromium', 'mobile-chromium'],
        testMatch: /legal-publication\.spec\.ts/,
        use: { ...devices['Desktop Chrome'] },
      },
      {
        // Deactivates the owner the publication journey registered, so it runs after that journey (support/ops-operators.ts).
        name: 'ops-setup',
        dependencies: ['cross-app-chromium'],
        testMatch: /\/e2e\/ops\/operators\.setup\.ts$/,
        retries: 0,
      },
      {
        // The operations journeys keep their video and trace when they pass too: CI uploads this directory of a passing run
        // for the Owner to watch.
        name: 'ops-journey-chromium',
        dependencies: ['ops-setup'],
        testMatch: /\/e2e\/ops\/.*\.spec\.ts$/,
        testIgnore: OPS_NOTICES,
        outputDir: 'test-results-ops',
        use: { ...devices['Desktop Chrome'], trace: 'on', video: 'on' },
      },
      {
        // A critical notice opens a window over every member's arrival screen, so its journey runs after the others.
        name: 'ops-notices-chromium',
        dependencies: ['ops-journey-chromium'],
        testMatch: OPS_NOTICES,
        outputDir: 'test-results-ops',
        use: { ...devices['Desktop Chrome'], trace: 'on', video: 'on' },
      },
    ],
    process.env.DORMDURI_E2E_PART,
  ),
  webServer: [
    {
      // The legal last success directory exists before the Web starts, as the Web image makes it on the user host.
      command: `mkdir -p ${E2E_LEGAL_LAST_SUCCESS_DIR} && pnpm dev --hostname 127.0.0.1 --port 3000`,
      cwd: '../apps/web',
      env: {
        API_URL: `http://127.0.0.1:${USER_API_PORT}`,
        // The BFF refuses a write whose Origin is not the app's own address.
        WEB_APP_URL: USER_WEB_URL,
        DORMDURI_LEGAL_LAST_SUCCESS_DIR: E2E_LEGAL_LAST_SUCCESS_DIR,
        // The harness has no ingress, so the ticket response sends the browser to the API's own port for the socket.
        DORMDURI_REALTIME_SOCKET_ORIGIN: `http://127.0.0.1:${USER_API_PORT}`,
      },
      url: USER_WEB_URL,
      reuseExistingServer: false,
      timeout: 180_000,
    },
    {
      // The production build (apps/backoffice-web README §7), on its fixed origin.
      command: 'pnpm exec next start -p 4300',
      cwd: '../apps/backoffice-web',
      env: {
        BACKOFFICE_API_URL: `http://127.0.0.1:${BACKOFFICE_API_PORT}`,
        NEXT_TELEMETRY_DISABLED: '1',
      },
      url: `${BACKOFFICE_WEB_URL}/login`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
