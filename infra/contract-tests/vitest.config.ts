import { defineConfig } from 'vitest/config';

// Infrastructure contracts that read only repository files (infra, docs, workflows and the deploy inputs of the apps).
// The specs resolve the repository root from the working directory, so CI and the package scripts run them from
// this directory (pnpm --dir infra/contract-tests test).
export default defineConfig({
  test: {
    include: ['operations/**/*.spec.ts'],
    environment: 'node',
    globals: false,
    clearMocks: true,
    restoreMocks: true,
    pool: 'forks',
  },
});
