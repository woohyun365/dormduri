import { runReferenceSeed } from './common/reference-seed-runner.js';
import { seedAllReferenceData } from './seed-all-reference-data.js';

runReferenceSeed('all', seedAllReferenceData).catch((error) => {
  console.error('[reference-seed] all failed', error);
  process.exitCode = 1;
});
