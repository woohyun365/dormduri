import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { useIntegrationTestSuite } from '#api-test/integration/_support/integration-suite.js';
import { RELEASE_SMOKE_AUTH_METRICS } from './release-smoke-auth-metrics.js';

// Same match as the release smoke script: a HELP line or a sample line that starts with the metric name.
function scrapeHasMetric(scrape: string, metric: string): boolean {
  return scrape
    .split('\n')
    .some((line) => line.startsWith(`# HELP ${metric}`) || line.startsWith(metric));
}

describe('Fresh API process metrics', () => {
  const suite = useIntegrationTestSuite('fresh_process_metrics');

  // The release smoke and the restore drill scrape a new API process that has not served any auth
  // request yet.
  it('exposes every auth metric the release smoke requires before any auth request', async () => {
    const response = await request(suite.app.getHttpServer() as Parameters<typeof request>[0]).get(
      '/internal/metrics',
    );
    expect(response.status).toBe(200);

    const missing = RELEASE_SMOKE_AUTH_METRICS.filter(
      (metric) => !scrapeHasMetric(response.text, metric),
    );
    expect(missing).toEqual([]);
  });

  // The account journey dashboard shows 0 for a step nobody has taken yet, the password change code steps included
  // (D-PO7): a new process adds every series of the product journey counter at 0.
  it('adds every account journey series at 0 before any request', async () => {
    const response = await request(suite.app.getHttpServer() as Parameters<typeof request>[0]).get(
      '/internal/metrics',
    );
    expect(response.status).toBe(200);

    const samples = response.text
      .split('\n')
      .filter((line) => line.startsWith('api_auth_journey_steps_total{'));
    expect(samples).toHaveLength(20);
    expect(samples.filter((line) => !line.endsWith(' 0'))).toEqual([]);
    expect(
      samples.filter(
        (line) => line.includes('flow="password_change"') && line.includes('step="code_verify"'),
      ),
    ).toHaveLength(1);
  });
});
