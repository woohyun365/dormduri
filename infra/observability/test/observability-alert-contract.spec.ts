import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  collectStrings,
  observabilityRoot,
  readDashboardFiles,
  readInfraFile,
  repoRoot,
} from './observability-test.support.js';

// 경보 rule 파일 전부(Prometheus·Loki). 경로는 infra/observability 기준이다.
function alertRuleFileNames(): string[] {
  return ['prometheus/rules', 'loki/rules'].flatMap((directory) =>
    readdirSync(join(observabilityRoot, directory))
      .filter((name) => name.endsWith('.yml'))
      .sort()
      .map((name) => `${directory}/${name}`),
  );
}

// GitHub heading anchor(소문자, `-`·`_` 밖 문장 부호 제거, 공백은 `-`)와 명시 `id` anchor. Fenced code(```) 안의 `#` 줄과
// `id="…"`는 GitHub가 anchor로 만들지 않으므로 뺀다.
function markdownAnchors(markdown: string): string[] {
  const content = markdown.replace(/^```.*$[\s\S]*?^```[ \t]*$/gmu, '');
  const headings = Array.from(content.matchAll(/^#{1,6} (.+)$/gmu), ([, heading = '']) =>
    heading
      .toLowerCase()
      .replace(/[^\p{L}\p{N} _-]/gu, '')
      .replace(/ /gu, '-'),
  );
  const ids = Array.from(content.matchAll(/\bid="([^"]+)"/gu), ([, id = '']) => id);
  return [...headings, ...ids];
}

// Prometheus rule 파일 전부(api·retention·background job·database·host·observability·smoke). 운영 설정 image도 이 디렉터리를
// 통째로 담는다(infra/observability/Dockerfile).
function readPrometheusRuleFiles(): string[] {
  return readdirSync(join(observabilityRoot, 'prometheus/rules'))
    .filter((name) => name.endsWith('.yml'))
    .sort()
    .map((name) => readInfraFile(`prometheus/rules/${name}`));
}

// Auth 경보 넷(메일 실패·outbox 지연·renewal 재사용·가입 제출 남용)은 rule이 있는지만이 아니라 promtool test(prometheus/tests/api-alerts.test.yml)의
// 발화 case와 비발화 case로 지킨다. 표현식의 label 짝이 맞지 않아 울리지 않는 rule은 발화 case가 잡는다.
const authAlertsWithRuleTests = [
  'AuthMailFailureSpike',
  'AuthMailOutboxLagHigh',
  'AuthSessionRenewalReuseDetected',
  'AuthSignupFinalizationAbuse',
] as const;

const forbiddenLabels = ['email', 'ip', 'requestId', 'sessionId', 'threadId', 'token', 'userId'];
const trackedPrometheusQueryMetricFamilies = [
  'api_auth_journey_steps_total',
  'api_auth_login_attempts_total',
  'api_auth_login_password_verify_duration_seconds_bucket',
  'api_auth_login_password_verify_in_flight',
  'api_auth_mail_dispatch_total',
  'api_auth_mail_outbox_lag_seconds',
  'api_auth_sensitive_mutations_total',
  'api_auth_session_renewals_total',
  'api_auth_signup_final_admission_total',
  'api_auth_signup_password_hash_total',
  'api_background_job_failures_total',
  'api_background_job_last_success_timestamp_seconds',
  'api_background_job_task_failures_total',
  'api_chat_realtime_rejections_total',
  'api_db_table_dead_tuple_ratio',
  'api_db_table_dead_tuples',
  'api_exceptions_total',
  'api_http_request_duration_seconds_bucket',
  'api_http_request_in_flight',
  'api_http_requests_total',
  'api_legal_document_reads_total',
  'api_prisma_pool_connections',
  'api_prisma_transaction_retries_total',
  'api_realtime_connected_sockets',
  'api_realtime_dispatch_batches_total',
  'api_realtime_dispatch_oldest_claimed_outbox_lag_seconds',
  'api_realtime_rejections_total',
  'api_retention_backlog_total',
  'api_retention_sweep_duration_seconds_bucket',
  'api_retention_task_disposed_total',
  'api_retention_task_overdue_seconds',
  'process_resident_memory_bytes',
  'process_start_time_seconds',
] as const;

function collectPrometheusQueryMetricFamilies(): string[] {
  const querySources = [
    ...readPrometheusRuleFiles(),
    ...readDashboardFiles().flatMap((file) => collectStrings(file.parsed)),
  ];

  return [
    ...new Set(
      querySources.flatMap((source) =>
        Array.from(source.matchAll(/\b(?:api|nodejs|process)_[a-zA-Z0-9_:]+/gu), ([name]) => name),
      ),
    ),
  ].sort();
}

describe('observability alert contract', () => {
  it('scrapes authenticated API metrics and wires operational alerts', () => {
    const prometheus = readInfraFile('prometheus/prometheus.yml');
    const rules = readInfraFile('prometheus/rules/api-alerts.yml');
    expect(prometheus).toContain('metrics_path: /internal/metrics');
    expect(prometheus).toContain(
      'credentials_file: /etc/prometheus/secrets/api-metrics-bearer-token',
    );
    for (const alert of [
      'ApiHigh5xxRate',
      'ApiP95LatencyHigh',
      ...authAlertsWithRuleTests,
      'ApiLegalReadDegraded',
    ]) {
      expect(rules).toContain(alert);
    }
  });

  it('keeps a firing and a quiet promtool case for every Auth alert', () => {
    const ruleTests = readInfraFile('prometheus/tests/api-alerts.test.yml');
    for (const alert of authAlertsWithRuleTests) {
      expect(ruleTests, alert).toMatch(
        new RegExp(`alertname: ${alert}\\n\\s+exp_alerts:\\n\\s+- exp_labels:`, 'u'),
      );
      expect(ruleTests, alert).toMatch(
        new RegExp(`alertname: ${alert}\\n\\s+exp_alerts: \\[\\]`, 'u'),
      );
    }
  });

  it('renders Slack routing without committed webhook secrets', () => {
    const env = readInfraFile('.env.observability.example');
    const template = readInfraFile('alertmanager/alertmanager.yml.template');
    expect(env).toContain('SLACK_ALERTMANAGER_ENABLED=false');
    expect(env).not.toContain('hooks.slack.com/services/');
    expect(template).toContain('__SLACK_ALERT_WEBHOOK_URL__');
    expect(readInfraFile('alertmanager/alertmanager.noop.yml.template')).toContain(
      'receiver: noop',
    );
  });

  it('does not use request-scoped labels in queries or alert rules', () => {
    const config = [
      readInfraFile('prometheus/prometheus.yml'),
      readInfraFile('prometheus/prometheus.production.yml'),
      ...readPrometheusRuleFiles(),
      ...readDashboardFiles().map((file) => file.source),
    ].join('\n');
    for (const label of forbiddenLabels) {
      expect(config).not.toMatch(new RegExp(`[,{]\\s*${label}\\s*=`));
    }
  });

  // Slack template(alertmanager/templates/slack.tmpl)은 rule의 summary를 거르지 않고 출력하고 runbook은 저장소 경로 형식만 남긴다.
  // 그래서 Prometheus·Loki rule 파일은 alert마다 한 줄 고정 문구 summary와 저장소 경로 runbook을 두고, template 치환
  // ($labels·$value·{{ }})을 어디에도 쓰지 않는다(infra/observability/slack/slack-alert-payload.md).
  it('keeps every alert summary and runbook annotation as fixed text', () => {
    const ruleFiles = alertRuleFileNames();
    expect(ruleFiles).toContain('loki/rules/web-bff-alerts.yml');
    for (const file of ruleFiles) {
      const source = readInfraFile(file);
      expect(source, file).not.toMatch(/\{\{|\}\}|\$labels|\$value|\$externalLabels/u);
      const alerts = source.match(/^\s*- alert:/gmu)?.length ?? 0;
      const summaries = [...source.matchAll(/^\s+summary:\s*(.*)$/gmu)].map((match) => match[1]);
      const runbooks = [...source.matchAll(/^\s+runbook:\s*(.*)$/gmu)].map((match) => match[1]);
      expect(alerts, file).toBeGreaterThan(0);
      expect(summaries, file).toHaveLength(alerts);
      expect(runbooks, file).toHaveLength(alerts);
      for (const summary of summaries) expect(summary, file).toMatch(/^[^\s|>'"][^{}$]*$/u);
      for (const runbook of runbooks) {
        expect(runbook, file).toMatch(
          /^(?:infra|docs)\/[A-Za-z0-9/_.-]+(?:#[\p{Script=Hangul}A-Za-z0-9_-]+)?$/u,
        );
      }
    }
  });

  // Slack 경보 본문은 runbook annotation을 그대로 싣고 운영자는 그 경로로 대응 절을 연다. 그래서 annotation은 저장소에 있는 파일을
  // 가리키고, `#` 조각이 있으면 그 파일 heading의 GitHub anchor나 명시 `id`와 맞는다(#1122).
  it('points every alert runbook annotation at a repository file and an existing anchor', () => {
    const missing: string[] = [];
    for (const file of alertRuleFileNames()) {
      for (const [, runbook = ''] of readInfraFile(file).matchAll(/^\s+runbook:\s*(.*)$/gmu)) {
        const [path = '', anchor] = runbook.split('#');
        const target = join(repoRoot, path);
        if (!existsSync(target) || !statSync(target).isFile())
          missing.push(`${file}: ${runbook} (file)`);
        else if (
          anchor !== undefined &&
          !markdownAnchors(readFileSync(target, 'utf8')).includes(anchor)
        )
          missing.push(`${file}: ${runbook} (anchor)`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('locks the metric families referenced by Prometheus rules and Grafana queries', () => {
    expect(collectPrometheusQueryMetricFamilies()).toEqual([
      ...trackedPrometheusQueryMetricFamilies,
    ]);
  });

  // 한 주소가 렌더 경로 요청 한도를 넘기면 ingress가 429로 끝내고 접속 log에 남긴다(D-LC17). 그 429가 10분 동안 이어지면
  // ingress warning이다. 식이 렌더 경로 429만 세는지는 Alloy fixture 시험이 Loki에서 평가해 본다(alloy-pipeline.mjs).
  it('routes render path ingress 429 through the Loki ruler as an ingress warning', () => {
    const rules = readInfraFile('loki/rules/ingress-alerts.yml');
    expect(alertRuleFileNames()).toContain('loki/rules/ingress-alerts.yml');
    expect(rules).toMatch(/^\s+- alert: IngressRenderRateLimited$/mu);
    expect(rules).toMatch(/^\s+for: 10m$/mu);
    expect(rules).toMatch(/^\s+severity: warning$/mu);
    expect(rules).toMatch(/^\s+service: ingress$/mu);
    expect(rules).toMatch(/^\s+runbook: infra\/observability\/runbooks\/ingress-rate-limit\.md$/mu);
    expect(rules).toContain('{service="ingress"}');
    expect(rules).toContain('status="429"');
    // Slack template은 허용 목록 밖 service를 가리므로 ingress가 그 목록에 있어야 경보가 어디서 왔는지 보인다.
    expect(readInfraFile('alertmanager/templates/slack.tmpl')).toMatch(
      /dormduri\.slack\.service" \}\}\{\{ if match "\^\([a-z|]*\bingress\b[a-z|]*\)\$"/u,
    );
    for (const label of forbiddenLabels) {
      expect(rules).not.toMatch(new RegExp(`[,{]\\s*${label}\\s*=`));
    }
  });

  it('routes bounded Web BFF failure symptoms through the Loki ruler', () => {
    const loki = readInfraFile('loki/loki.yml');
    const rules = readInfraFile('loki/rules/web-bff-alerts.yml');
    expect(loki).toContain('alertmanager_url: http://alertmanager:9093');
    expect(rules).toContain('WebBffFailureRateHigh');
    expect(rules).toContain('web_bff_request_completed');
    for (const label of forbiddenLabels) {
      expect(rules).not.toMatch(new RegExp(`[,{]\\s*${label}\\s*=`));
    }
  });
});
