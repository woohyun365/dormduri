import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  BASELINE_FILE,
  type ContextBaseline,
  compareWithBaseline,
  judgeContextGraph,
  readBaseline,
  readContextGraph,
  readManifest,
  shrinkBaseline,
} from './context-graph.ts';

// Usage: pnpm --dir apps/api context:baseline. The backoffice API keeps no baseline file, so it has no such command.
// Removes the baseline lines whose violation is gone. A new violation leaves the file as it is and exits 1: fix the
// import instead. --initial writes the first baseline and refuses when the file is there.
const apiRoot = process.cwd();
const baselineFile = join(apiRoot, BASELINE_FILE);
const manifest = readManifest(apiRoot);
const findings = judgeContextGraph(manifest, readContextGraph(apiRoot, manifest));

function save({ upward, nonPublic }: ContextBaseline) {
  writeFileSync(baselineFile, `${JSON.stringify({ upward, nonPublic }, null, 2)}\n`);
  console.log(`${BASELINE_FILE}: upward ${upward.length}, nonPublic ${nonPublic.length}`);
}

if (process.argv.includes('--initial')) {
  if (existsSync(baselineFile)) {
    console.error(
      `${BASELINE_FILE} is already there. Run without --initial to remove fixed lines.`,
    );
    process.exit(1);
  }
  save(findings);
} else {
  const baseline = readBaseline(apiRoot);
  const { added, fixed } = compareWithBaseline(findings, baseline);
  const next = shrinkBaseline(findings, baseline);
  if (next === undefined) {
    console.error(
      `New context violations. The baseline is unchanged; fix these imports:\n${added.join('\n')}`,
    );
    process.exit(1);
  }
  for (const line of fixed) console.log(`Removed ${line}`);
  save(next);
}
