import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { useIntegrationTestSuite } from '../_support/integration-suite.js';

const releaseSmokePath = resolve(process.cwd(), '../../infra/user-host/api/api-release-smoke.sh');

// The release smoke and the restore drill scrape a new API process that has not served any auth
// request yet. Its required metric list is read from the script so the two cannot drift.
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

// Same match as the script: a HELP line or a sample line that starts with the metric name.
function scrapeHasMetric(scrape: string, metric: string): boolean {
  return scrape
    .split('\n')
    .some((line) => line.startsWith(`# HELP ${metric}`) || line.startsWith(metric));
}

describe('Fresh API process metrics', () => {
  const suite = useIntegrationTestSuite('fresh_process_metrics');

  it('exposes every auth metric the release smoke requires before any auth request', async () => {
    const required = releaseSmokeRequiredMetrics();
    expect(required).toHaveLength(9);

    const response = await request(suite.app.getHttpServer() as Parameters<typeof request>[0]).get(
      '/internal/metrics',
    );
    expect(response.status).toBe(200);

    const missing = required.filter((metric) => !scrapeHasMetric(response.text, metric));
    expect(missing).toEqual([]);
  });
});
