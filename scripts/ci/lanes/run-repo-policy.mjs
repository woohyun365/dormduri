#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { selectTestFiles } from './repo-policy-test-files.mjs';

const repoRoot = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const args = process.argv.slice(2);
let testFiles;
try {
  testFiles = selectTestFiles(repoRoot, args);
} catch (error) {
  console.error(error.message);
  process.exit(2);
}
// The CI row of the agent workflow suite hands the suite to the agent harness's own sub-selection when the CI plan gives
// it a comparison (KNU_AGENT_CI, scripts/ci/lanes/ci-plan.mjs): a pull request runs every test but the closed ones the
// change does not reach, a dev push runs every test under the read trace as that commit's index (OSS-RL P7 ③a,
// scripts/agents/common/evidence-selector.mjs `ciRun`). Without it the suite runs whole, as every local run does.
if (
  process.env.KNU_AGENT_CI &&
  args.length === 2 &&
  args[0] === '--suite' &&
  args[1] === 'agent-workflow'
) {
  const { ciRun } = await import('../../agents/common/evidence-selector.mjs');
  process.exit(
    await ciRun({ root: repoRoot, tests: testFiles, context: process.env.KNU_AGENT_CI }),
  );
}
const result = spawnSync(process.execPath, ['--test', ...testFiles], {
  cwd: repoRoot,
  stdio: 'inherit',
});

process.exit(result.status ?? 1);
