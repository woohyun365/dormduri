import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  collectStrings,
  observabilityRoot,
  readDashboardFiles,
  readInfraFile,
  repoRoot,
  stripCommentLines,
} from './observability-test.support.js';

const requiredFiles = [
  'compose.base.yml',
  'compose.resources.yml',
  'compose.production.yml',
  'production-operations.json',
  '.env.observability.example',
  'prometheus/prometheus.yml',
  'prometheus/render-prometheus-config.sh',
  'alertmanager/render-alertmanager-config.sh',
  'alertmanager/alertmanager.yml.template',
  'grafana/provisioning/datasources/datasources.yml',
  'grafana/provisioning/dashboards/dashboards.yml',
  'grafana/dashboards/account-journey.json',
  'grafana/dashboards/api-overview.json',
  'grafana/dashboards/realtime-auth-retention.json',
  'grafana/dashboards/web-bff-reliability.json',
  'loki/loki.yml',
  'loki/rules/web-bff-alerts.yml',
  'alloy/config.alloy',
  'alloy/pipeline.alloy',
  'prometheus/prometheus.production.yml',
  'alertmanager/alertmanager.production.yml',
  'Dockerfile',
];

describe('observability stack', () => {
  it('keeps the private repo-native stack and file-provisioned dashboards', () => {
    expect(requiredFiles.filter((path) => !existsSync(join(observabilityRoot, path)))).toEqual([]);
    expect(
      ['infra/rehearsal/compose.observability.yml', 'infra/rehearsal/compose.web.yml'].filter(
        (path) => !existsSync(join(repoRoot, path)),
      ),
    ).toEqual([]);
    const compose = readInfraFile('compose.base.yml');
    expect(compose).toContain('127.0.0.1:${PROMETHEUS_PORT:-9090}:9090');
    expect(compose).toContain('127.0.0.1:${GRAFANA_PORT:-3001}:3000');
    expect(compose).not.toMatch(/-\s+['"]?0\.0\.0\.0:/);

    const datasources = readInfraFile('grafana/provisioning/datasources/datasources.yml');
    expect(datasources).toContain('uid: prometheus');
    expect(datasources).toContain('uid: loki');
    expect(readDashboardFiles().map((file) => file.path)).toEqual([
      'grafana/dashboards/account-journey.json',
      'grafana/dashboards/api-overview.json',
      'grafana/dashboards/realtime-auth-retention.json',
      'grafana/dashboards/web-bff-reliability.json',
    ]);
  });

  it('keeps log labels low-cardinality', () => {
    // 수집 대상은 config.alloy, label 정리와 행 가림은 config.alloy가 import하는 pipeline.alloy가 소유한다.
    const alloy = stripCommentLines(readInfraFile('alloy/config.alloy'));
    const pipeline = stripCommentLines(readInfraFile('alloy/pipeline.alloy'));
    expect(readInfraFile('loki/loki.yml')).toContain('retention_period: 720h');
    expect(alloy).toContain('filename = "/etc/alloy/pipeline.alloy"');
    expect(pipeline).toContain('values = ["service", "env", "container", "level"]');
    const forbidden = ['email', 'ip', 'requestId', 'sessionId', 'threadId', 'token', 'userId'];
    for (const label of forbidden) {
      expect(alloy).not.toMatch(new RegExp(`\\b${label}\\s*=`));
      expect(pipeline).not.toMatch(new RegExp(`\\b${label}\\s*=`));
    }
    expect(alloy).toContain('regex         = "api|ingress|web"');
    expect(alloy).toContain('action        = "keep"');
    expect(alloy).toContain('sys.env("OBSERVABILITY_ENV")');
  });

  it('keeps dashboards backed by API metrics', () => {
    const text = readDashboardFiles()
      .flatMap((file) => collectStrings(file.parsed))
      .join('\n');
    for (const metric of [
      'api_http_requests_total',
      'api_http_request_duration_seconds',
      'api_background_job_task_failures_total',
      'api_retention_backlog_total',
      'api_retention_task_overdue_seconds',
      'api_prisma_pool_connections',
    ]) {
      expect(text).toContain(metric);
    }
  });

  it('keeps the Web BFF dashboard on bounded outcomes and latency percentiles', () => {
    const dashboard = readInfraFile('grafana/dashboards/web-bff-reliability.json');
    expect(dashboard).toContain('web_bff_request_completed');
    expect(dashboard).toContain('count_over_time');
    expect(dashboard).toContain('quantile_over_time(0.50');
    expect(dashboard).toContain('quantile_over_time(0.95');
    expect(dashboard).toContain('quantile_over_time(0.99');
  });

  it('shows whether product metrics are counted, by outcome only', () => {
    const file = readDashboardFiles().find(
      (candidate) => candidate.path === 'grafana/dashboards/api-overview.json',
    );
    const text = collectStrings(file?.parsed).join('\n');
    for (const metric of ['api_entry_signal_total', 'api_signup_source_total']) {
      expect(text).toContain(`sum by (outcome) (increase(${metric}[1h]))`);
    }
  });

  it('keeps the account journey dashboard on the product journey counter and its closed labels', () => {
    const file = readDashboardFiles().find(
      (candidate) => candidate.path === 'grafana/dashboards/account-journey.json',
    );
    expect(file).toBeDefined();
    const dashboard = file?.parsed as {
      uid?: string;
      editable?: boolean;
      timezone?: string;
      panels?: { targets?: { expr?: string }[] }[];
    };
    expect(dashboard.uid).toBe('dormduri-account-journey');
    expect(dashboard.editable).toBe(false);
    expect(dashboard.timezone).toBe('Asia/Seoul');
    const expressions = (dashboard.panels ?? []).flatMap((panel) =>
      (panel.targets ?? []).map((target) => target.expr ?? ''),
    );
    expect(expressions.length).toBeGreaterThan(0);
    for (const expression of expressions) {
      // The product journey counter only: the Auth operations metrics also count synthetic accounts (D-PO7).
      expect(expression.match(/api_[a-z0-9_]+/g)).toEqual(
        expect.arrayContaining(['api_auth_journey_steps_total']),
      );
      expect(new Set(expression.match(/api_[a-z0-9_]+/g))).toEqual(
        new Set(['api_auth_journey_steps_total']),
      );
      for (const [, labels = ''] of expression.matchAll(/\bby\s*\(([^)]*)\)/g)) {
        for (const label of labels.split(',').map((name) => name.trim())) {
          expect(['flow', 'step', 'outcome']).toContain(label);
        }
      }
    }
    const text = expressions.join('\n');
    for (const flow of ['signup', 'login', 'password_change']) {
      expect(text).toContain(`flow="${flow}"`);
    }
    // The password change code steps have columns of their own (Owner DJ-Q1).
    expect(text).toMatch(/flow="password_change"[^\n]*code_send/);
    expect(text).toMatch(/flow="password_change"[^\n]*code_verify/);
  });

  it('keeps the Web local rehearsal on a production standalone image and private ports', () => {
    const compose = readFileSync(join(repoRoot, 'infra/rehearsal/compose.web.yml'), 'utf8');
    const dockerfile = readFileSync(join(repoRoot, 'apps/web/docker/Dockerfile'), 'utf8');

    expect(compose).toContain('dockerfile: apps/web/docker/Dockerfile');
    expect(compose).toContain('127.0.0.1:${WEB_REHEARSAL_PORT:-3300}:3000');
    expect(compose).toContain("WEB_BFF_OPERATIONAL_LOGGING_ENABLED: '1'");
    expect(dockerfile).toContain('.next/standalone');
    expect(dockerfile).toContain('apps/web/server.js');
  });
});
