import { defineConfig } from 'vitest/config';

// The infrastructure tests, one Vitest project per component (infra/<component>/): the component's script tests
// (scripts/**/*.test.mjs) and its TypeScript contract specs (test/**/*.spec.ts), which read only repository files. Each
// component's Nx project runs its own Vitest project (`vitest run --project <component>` from this directory), so CI
// runs every infra test once. Tests resolve the repository root from their own location.
export const COMPONENTS = [
  'user-host',
  'backoffice-host',
  'observability',
  'aws',
  'database',
  'rehearsal',
  'release',
  'tooling',
  'load-test',
] as const;

export default defineConfig({
  test: {
    projects: COMPONENTS.map((component) => ({
      extends: true,
      test: {
        name: component,
        root: component,
        include: ['scripts/**/*.test.mjs', 'test/**/*.spec.ts'],
      },
    })),
    environment: 'node',
    globals: false,
    clearMocks: true,
    restoreMocks: true,
    pool: 'forks',
  },
});
