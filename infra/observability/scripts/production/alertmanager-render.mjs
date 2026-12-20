// 운영 Alertmanager 설정(alertmanager.production.yml + templates/slack.tmpl)이 Slack에 보내는 실제 payload 시험(production-api-
// baseline D-AB16, issue #240). 실제 Alertmanager가 webhook URL 파일이 가리키는 capture server로 보낸 body를 judge가 대조한다.
// fixture label·annotation 이름은 DB의 secret·content·identifier 열 이름이고(packages/database/prisma/role-grants/column-classes.csv),
// 그 값과 닫힌 label에 넣은 허용 밖 값이 payload 어디에도(fallback·title·text·footer) 없어야 한다. critical firing에만
// `<!channel>`이 붙는다. 운영 경보(channel="operations", backoffice-operations-foundation D-BOF6)는 운영 webhook 파일로 가고,
// 고위험 추가 접수 경보는 풀림 알림을 보내지 않으며, 풀린 운영 경보를 30초 안에 같은 label로 다시 보내면 둘째 알림이 온다(BO-F28).
// 판정(judge)은 container 없이 돌고(alertmanager-render.test.mjs), 실행은 infra/tooling/scripts/check/validate-runtime-configs.mjs가
// 부른다.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export const FIXTURE_LABEL =
  'dormduri.local.created-by=infra/observability/scripts/production/alertmanager-render.mjs';
const FORBIDDEN_CLASSES = new Set(['secret', 'content', 'identifier']);
// template이 출력하는 annotation. rule 파일이 고정 문구만 두는 두 값이라(API 경보 contract test가 고정) fixture도 고정 문구다.
const PRINTED_ANNOTATIONS = new Set(['summary', 'runbook']);

export function forbiddenColumnNames(csvText) {
  const names = new Set();
  for (const line of csvText.trim().split('\n').slice(1)) {
    const [, column, columnClass] = line.split(',');
    if (FORBIDDEN_CLASSES.has(columnClass) && /^[A-Za-z_][A-Za-z0-9_]*$/u.test(column))
      names.add(column);
  }
  return [...names].sort();
}

// critical: 열 이름을 label·annotation 이름으로 단 alert. 허용 label은 닫힌 값이다.
// warning: 허용 label 자리에 허용 밖 값을 넣은 alert. 모두 `redacted`·`unknown`·기본 runbook으로 바뀌어야 한다.
export function buildFixtures(columns) {
  const sentinel = (index) => `dormduri-fixture-sentinel-${String(index).padStart(3, '0')}`;
  const extraLabels = Object.fromEntries(columns.map((name, index) => [name, sentinel(index)]));
  const extraAnnotations = Object.fromEntries(
    columns
      .filter((name) => !PRINTED_ANNOTATIONS.has(name))
      .map((name, index) => [name, sentinel(columns.length + index)]),
  );
  const leaked = [
    'owner@example.com',
    '203.0.113.9',
    'Bearer fixture-token-value',
    'https://evil.example/?token=fixture',
    'redact-me-alertname',
  ];
  const critical = {
    labels: {
      ...extraLabels,
      alertname: 'DormduriFixtureCritical',
      severity: 'critical',
      service: 'api',
      env: 'production',
    },
    annotations: {
      ...extraAnnotations,
      summary: 'fixture critical summary',
      runbook: 'infra/observability/runbooks/production-stack.md#경보-대응',
    },
  };
  const warning = {
    labels: {
      alertname: leaked[4],
      severity: 'warning',
      service: leaked[0],
      env: leaked[1],
    },
    // runbook: 저장소 경로 뒤 anchor 자리에 URL·token을 넣는다. 경로 형식 밖이라 기본 runbook으로 바뀌어야 한다.
    annotations: {
      summary: 'fixture warning summary',
      runbook: `infra/observability/README.md#${leaked[3]}`,
      description: leaked[2],
    },
  };
  const sentinels = [...Object.values(extraLabels), ...Object.values(extraAnnotations), ...leaked];
  return { alerts: [critical, warning], sentinels };
}

export const ALERT_WEBHOOK_PATH = '/services/fixture';
export const OPERATIONS_WEBHOOK_PATH = '/services/operations';
export const OPERATIONS_REFIRE_LIMIT_MS = 30_000;
const OPERATIONS_RUNBOOK = 'infra/release/runbooks/backoffice-stage-deploy.md#운영-경보-대응';

// 운영 fixture 둘: 일반 운영 경보와 고위험 추가 접수 경보(풀림 없는 receiver). label은 rule과 같은 고정 값이다.
export function buildOperationsFixtures() {
  const labels = {
    severity: 'warning',
    service: 'backoffice',
    env: 'production',
    channel: 'operations',
  };
  const annotations = (summary) => ({ summary, runbook: OPERATIONS_RUNBOOK });
  return {
    operations: {
      labels: { ...labels, alertname: 'DormduriFixtureOperations' },
      annotations: annotations('fixture operations summary'),
    },
    added: {
      labels: { ...labels, alertname: 'HighRiskReportAdded' },
      annotations: annotations('fixture added summary'),
    },
  };
}

// payloads: 운영 webhook이 받은 body를 받은 순서대로. refireDelayMs: 풀림을 보낸 뒤 다시 보내기까지 걸린 시간.
export function judgeOperationsPayloads(payloads, refireDelayMs) {
  const problems = [];
  const titles = payloads.map((payload) => payload.attachments?.[0]?.title ?? '');
  const count = (title) => titles.filter((value) => value === title).length;
  const firing = '[FIRING] warning backoffice/DormduriFixtureOperations';
  const resolved = '[RESOLVED] warning backoffice/DormduriFixtureOperations';
  if (count(firing) !== 2)
    problems.push(`expected two operations firing payloads, got ${count(firing)}`);
  if (count(resolved) !== 1)
    problems.push(`expected one operations resolved payload, got ${count(resolved)}`);
  if (count('[FIRING] warning backoffice/HighRiskReportAdded') !== 1)
    problems.push('expected one added-report firing payload');
  if (count('[RESOLVED] warning backoffice/HighRiskReportAdded') !== 0)
    problems.push('the added-report alert sent a resolved payload');
  const resolvedAt = titles.indexOf(resolved);
  if (resolvedAt === -1 || titles.indexOf(firing, resolvedAt) === -1)
    problems.push('no operations firing payload after the resolved one');
  if (!(refireDelayMs < OPERATIONS_REFIRE_LIMIT_MS))
    problems.push(`the operations alert was sent again after ${refireDelayMs}ms, not within 30s`);
  for (const payload of payloads) {
    if (payload.channel !== '#dormduri-operations')
      problems.push('operations payload channel differs');
    if (/<!channel>/u.test(payload.attachments?.[0]?.text ?? ''))
      problems.push('operations payload mentions the channel');
  }
  return problems;
}

const textOf = (payload) =>
  JSON.stringify(payload) + (payload.attachments ?? []).map((item) => item.text ?? '').join('\n');

// payloads: capture server가 받은 Slack body 목록. 문제 목록(빈 목록 = 통과)을 돌려준다.
export function judgeSlackPayloads(payloads, sentinels) {
  const problems = [];
  const byTitle = (pattern) =>
    payloads.filter((payload) => pattern.test(payload.attachments?.[0]?.title ?? ''));
  const critical = byTitle(/^\[FIRING\] critical api\/DormduriFixtureCritical$/u);
  const warning = byTitle(/^\[FIRING\] warning redacted\/redacted$/u);
  if (critical.length !== 1) problems.push(`expected one critical payload, got ${critical.length}`);
  if (warning.length !== 1)
    problems.push(`expected one redacted warning payload, got ${warning.length}`);
  if (payloads.length !== 2) problems.push(`expected two payloads, got ${payloads.length}`);
  for (const payload of payloads) {
    if (payload.channel !== '#dormduri-alerts') problems.push('payload channel differs');
    const text = textOf(payload);
    for (const value of sentinels) {
      if (text.includes(value)) problems.push(`payload holds ${value}`);
    }
    const fallback = payload.attachments?.[0]?.fallback ?? '';
    if (fallback !== payload.attachments?.[0]?.title)
      problems.push(`fallback is not the title: ${fallback}`);
  }
  if (critical[0]) {
    const text = critical[0].attachments[0].text;
    if (!text.startsWith('<!channel> ')) problems.push('critical payload lacks <!channel>');
    if (!text.includes('• *summary*: fixture critical summary'))
      problems.push('critical summary is missing');
    if (!text.includes('• *runbook*: infra/observability/runbooks/production-stack.md#경보-대응'))
      problems.push('critical runbook is missing');
    if (!text.includes('• *env*: production')) problems.push('critical env is missing');
  }
  if (warning[0]) {
    const text = warning[0].attachments[0].text;
    if (text.includes('<!channel>')) problems.push('warning payload mentions the channel');
    if (!text.includes('• *env*: unknown')) problems.push('an unknown env is not replaced');
    if (!text.includes('• *runbook*: infra/observability/README.md'))
      problems.push('an unknown runbook is not replaced');
    if (!text.includes('alertname=redacted, service=redacted, severity=warning'))
      problems.push('closed labels are not redacted');
  }
  return problems;
}

// capture server: 받은 body를 한 줄 JSON으로 stdout에 쓴다(docker logs로 읽는다).
const CAPTURE = `require('node:http').createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', () => {
    process.stdout.write('CAPTURED ' + JSON.stringify({ path: req.url, body }) + '\\n');
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
  });
}).listen(8080);`;

function docker(args, options = {}) {
  const result = spawnSync('docker', args, { encoding: 'utf8', ...options });
  if (result.status !== 0 && !options.allowFailure)
    throw new Error(`docker ${args.slice(0, 2).join(' ')} failed: ${result.stderr.trim()}`);
  return result;
}
const sleep = (milliseconds) => new Promise((done) => setTimeout(done, milliseconds));

// configDirectory: 관측 설정 image에서 꺼낸 alertmanager 디렉터리(host가 /etc/alertmanager로 mount하는 그 내용).
export async function runAlertmanagerRenderCheck({
  repoRoot,
  configDirectory,
  alertmanagerImage,
  nodeImage,
}) {
  const columns = forbiddenColumnNames(
    readFileSync(
      resolve(repoRoot, 'packages/database/prisma/role-grants/column-classes.csv'),
      'utf8',
    ),
  );
  const { alerts, sentinels } = buildFixtures(columns);
  const run = `${process.pid}-${Date.now()}`;
  const network = `dormduri-am-check-${run}`;
  const capture = `dormduri-am-check-capture-${run}`;
  const alertmanager = `dormduri-am-check-am-${run}`;
  const secrets = mkdtempSync(join(tmpdir(), 'dormduri-am-check-'));
  writeFileSync(join(secrets, 'slack-webhook-url'), `http://capture:8080${ALERT_WEBHOOK_PATH}\n`);
  writeFileSync(
    join(secrets, 'slack-operations-webhook-url'),
    `http://capture:8080${OPERATIONS_WEBHOOK_PATH}\n`,
  );
  try {
    docker(['network', 'create', '--label', FIXTURE_LABEL, network]);
    docker([
      'run',
      '-d',
      '--name',
      capture,
      '--network',
      network,
      '--network-alias',
      'capture',
      '--label',
      FIXTURE_LABEL,
      '--entrypoint',
      'node',
      nodeImage,
      '-e',
      CAPTURE,
    ]);
    docker([
      'run',
      '-d',
      '--name',
      alertmanager,
      '--network',
      network,
      '--label',
      FIXTURE_LABEL,
      '-p',
      '127.0.0.1::9093',
      '-v',
      `${configDirectory}:/etc/alertmanager:ro`,
      '-v',
      `${join(secrets, 'slack-webhook-url')}:/run/secrets/dormduri-observability/slack-webhook-url:ro`,
      '-v',
      `${join(secrets, 'slack-operations-webhook-url')}:/run/secrets/dormduri-observability/slack-operations-webhook-url:ro`,
      alertmanagerImage,
      '--config.file=/etc/alertmanager/alertmanager.production.yml',
      '--storage.path=/tmp/alertmanager',
      '--cluster.listen-address=',
    ]);
    const port = docker(['port', alertmanager, '9093/tcp'])
      .stdout.trim()
      .split('\n')[0]
      .split(':')
      .pop();
    const base = `http://127.0.0.1:${port}`;
    const post = async (list, attempts = 1) => {
      for (let attempt = 0; attempt < attempts; attempt += 1) {
        try {
          const response = await fetch(`${base}/api/v2/alerts`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(list),
          });
          if (response.ok) return true;
        } catch {
          // Alertmanager가 아직 듣지 않는다.
        }
        await sleep(1_000);
      }
      return false;
    };
    const captured = (path) =>
      docker(['logs', capture])
        .stdout.split('\n')
        .filter((line) => line.startsWith('CAPTURED '))
        .map((line) => JSON.parse(line.slice('CAPTURED '.length)))
        .filter((entry) => entry.path === path)
        .map((entry) => JSON.parse(entry.body));
    const waitFor = async (path, done, seconds) => {
      for (let attempt = 0; attempt < seconds && !done(captured(path)); attempt += 1)
        await sleep(1_000);
      return captured(path);
    };
    const startsAt = new Date().toISOString();
    if (
      !(await post(
        alerts.map((alert) => ({ ...alert, startsAt })),
        60,
      ))
    )
      return { problems: ['Alertmanager did not accept the fixture alerts'], payloads: 0 };
    await waitFor(ALERT_WEBHOOK_PATH, (list) => list.length >= alerts.length, 90);
    await sleep(2_000);
    const payloads = captured(ALERT_WEBHOOK_PATH);

    // 운영 경보: 둘이 울리고 → 둘을 풀고 → 일반 운영 경보만 30초 안에 다시 울린다.
    const { operations, added } = buildOperationsFixtures();
    const title = (status, alertname) => `[${status}] warning backoffice/${alertname}`;
    const has = (list, wanted) =>
      list.filter((payload) => payload.attachments?.[0]?.title === wanted).length;
    const fired = new Date().toISOString();
    await post([operations, added].map((alert) => ({ ...alert, startsAt: fired })));
    await waitFor(
      OPERATIONS_WEBHOOK_PATH,
      (list) =>
        has(list, title('FIRING', operations.labels.alertname)) >= 1 &&
        has(list, title('FIRING', added.labels.alertname)) >= 1,
      60,
    );
    const resolvedAt = Date.now();
    const endsAt = new Date(resolvedAt).toISOString();
    await post([operations, added].map((alert) => ({ ...alert, startsAt: fired, endsAt })));
    await waitFor(
      OPERATIONS_WEBHOOK_PATH,
      (list) => has(list, title('RESOLVED', operations.labels.alertname)) >= 1,
      25,
    );
    const refireDelayMs = Date.now() - resolvedAt;
    await post([{ ...operations, startsAt: new Date().toISOString() }]);
    await waitFor(
      OPERATIONS_WEBHOOK_PATH,
      (list) => has(list, title('FIRING', operations.labels.alertname)) >= 2,
      60,
    );
    // 풀림 없는 receiver가 늦게라도 풀림을 보내는지 group_interval 한 번 넘게 더 본다.
    await sleep(12_000);
    const operationsPayloads = captured(OPERATIONS_WEBHOOK_PATH);
    return {
      problems: [
        ...judgeSlackPayloads(payloads, sentinels),
        ...judgeOperationsPayloads(operationsPayloads, refireDelayMs),
      ],
      payloads: payloads.length + operationsPayloads.length,
    };
  } finally {
    docker(['rm', '-f', alertmanager, capture], { allowFailure: true });
    docker(['network', 'rm', network], { allowFailure: true });
    rmSync(secrets, { recursive: true, force: true });
  }
}
