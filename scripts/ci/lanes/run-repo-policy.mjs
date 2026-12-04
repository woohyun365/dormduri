#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
// Only that row loads the selector, and its target (scripts/ci/agents/project.json) reads scripts/agents/** as input. The
// repository policy targets that share this runner never load it, so it is loaded by its repository path, as the
// selector loads the test list: the target input check (target-inputs.test.mjs) follows relative imports as modules every
// target of this runner runs.
const AGENT_CI_MODULE = 'scripts/agents/common/evidence-selector.mjs';
if (
  process.env.KNU_AGENT_CI &&
  args.length === 2 &&
  args[0] === '--suite' &&
  args[1] === 'agent-workflow'
) {
  const { ciRun } = await import(pathToFileURL(join(repoRoot, AGENT_CI_MODULE)).href);
  process.exit(
    await ciRun({ root: repoRoot, tests: testFiles, context: process.env.KNU_AGENT_CI }),
  );
}
const result = spawnSync(process.execPath, ['--test', ...testFiles], {
  cwd: repoRoot,
  stdio: 'inherit',
});

process.exit(result.status ?? 1);
