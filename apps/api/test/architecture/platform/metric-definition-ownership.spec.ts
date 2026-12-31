import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ACCOUNT_LIFECYCLE_METRIC_DEFINITIONS } from '#user/account-lifecycle/observability/account-lifecycle-metric.definitions.js';
import { AUTH_METRIC_DEFINITIONS } from '#user/auth/observability/auth-metric.definitions.js';
import { BACKGROUND_JOB_METRIC_DEFINITIONS } from '#platform/background-jobs/background-job-metric.definitions.js';
import { CHAT_REALTIME_METRIC_DEFINITIONS } from '#matching/chat/realtime/chat-realtime-metric.definitions.js';
import { HEALTH_METRIC_DEFINITIONS } from '#platform/health/health-metric.definitions.js';
import { MEMBER_FEEDBACK_METRIC_DEFINITIONS } from '#engagement/member-feedback/observability/member-feedback-metric.definitions.js';
import { PRISMA_METRIC_DEFINITIONS } from '#platform/database/prisma-metric.definitions.js';
import { REALTIME_METRIC_DEFINITIONS } from '#platform/realtime/observability/realtime-metric.definitions.js';
import { RETENTION_METRIC_DEFINITIONS } from '#compliance/retention/observability/retention-metric.definitions.js';
import { ROOMMATE_SEARCH_METRIC_DEFINITIONS } from '#matching/roommate-search/observability/roommate-search-metric.definitions.js';
import { SEASON_METRIC_DEFINITIONS } from '#matching/seasons/operations/season-metric.definitions.js';

const sourceRoot = join(process.cwd(), 'src');
const ownerDefinitions = [
  ...ACCOUNT_LIFECYCLE_METRIC_DEFINITIONS,
  ...AUTH_METRIC_DEFINITIONS,
  ...BACKGROUND_JOB_METRIC_DEFINITIONS,
  ...CHAT_REALTIME_METRIC_DEFINITIONS,
  ...HEALTH_METRIC_DEFINITIONS,
  ...MEMBER_FEEDBACK_METRIC_DEFINITIONS,
  ...PRISMA_METRIC_DEFINITIONS,
  ...REALTIME_METRIC_DEFINITIONS,
  ...RETENTION_METRIC_DEFINITIONS,
  ...ROOMMATE_SEARCH_METRIC_DEFINITIONS,
  ...SEASON_METRIC_DEFINITIONS,
];

describe('Platform metric definition ownership', () => {
  it('keeps every product metric definition with its owning domain', () => {
    const definedNames = ownerDefinitions.map(({ name }) => name).sort();
    const recordedNames = productionTypeScriptFiles(sourceRoot)
      .filter((path) => !path.endsWith('metric.definitions.ts'))
      .flatMap((path) => [
        ...readFileSync(path, 'utf8').matchAll(/name:\s*['"](api_[a-z0-9_]+)['"]/gu),
      ])
      .map((match) => match[1]!)
      .filter((name) => !name.startsWith('api_http_') && name !== 'api_exceptions_total')
      .filter((name, index, names) => names.indexOf(name) === index)
      .sort();

    expect(recordedNames).toEqual(definedNames);
    expect(new Set(definedNames).size).toBe(definedNames.length);
  });

  it('keeps platform-owned definitions limited to database infrastructure', () => {
    expect(PRISMA_METRIC_DEFINITIONS.map(({ name }) => name).sort()).toEqual([
      'api_db_table_dead_tuple_ratio',
      'api_db_table_dead_tuples',
      'api_db_table_last_autovacuum_timestamp_seconds',
      'api_prisma_pool_connections',
      'api_prisma_transaction_retries_total',
    ]);

    // background-jobs, health and realtime sit in the platform folder and own their definitions.
    const platformDefinitionFiles = productionTypeScriptFiles(join(sourceRoot, 'platform'))
      .filter((path) => path.endsWith('metric.definitions.ts'))
      .map((path) => path.slice(sourceRoot.length + 1).replaceAll('\\', '/'))
      .filter((path) => !/^platform\/(?:background-jobs|health|realtime)\//u.test(path))
      .sort();
    expect(platformDefinitionFiles).toEqual(['platform/database/prisma-metric.definitions.ts']);
  });

  it('keeps the Prometheus adapter free of product metric vocabulary', () => {
    const adapter = readFileSync(
      join(sourceRoot, 'platform/observability/metrics/domain-prometheus-metrics.service.ts'),
      'utf8',
    );

    expect(adapter).not.toMatch(/api_(?:auth|chat|health|realtime|retention|roommate|seasons)_/u);
  });
});

function productionTypeScriptFiles(root: string): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = join(root, entry.name);
    if (entry.isDirectory()) {
      return productionTypeScriptFiles(path);
    }
    return entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts')
      ? [path]
      : [];
  });
}
