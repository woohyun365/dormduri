import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RELEASE_SMOKE_AUTH_METRICS } from '../../integration/platform/release-smoke-auth-metrics.js';

const releaseSmokePath = resolve(process.cwd(), '../../infra/user-host/api/api-release-smoke.sh');

// The required metric loop of the release smoke script, one metric per continued line.
function releaseSmokeRequiredMetrics(): string[] {
  const script = readFileSync(releaseSmokePath, 'utf8');
  const block = /^for metric in \\\n([\s\S]*?)^do$/mu.exec(script)?.[1];
  if (!block) {
    throw new Error('release smoke required metric loop not found');
  }
  return block
    .split('\n')
    .map((line) => line.replace(/\\$/u, '').trim())
    .filter((line) => line.length > 0);
}

describe('release smoke auth metrics', () => {
  it('the fresh process integration test checks exactly the metrics the release smoke requires', () => {
    expect(RELEASE_SMOKE_AUTH_METRICS).toEqual(releaseSmokeRequiredMetrics());
    expect(RELEASE_SMOKE_AUTH_METRICS).toHaveLength(9);
  });
});
