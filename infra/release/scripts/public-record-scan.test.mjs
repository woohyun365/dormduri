import assert from 'node:assert/strict';
import { test } from 'vitest';

import { ALLOWED_VALUES, FORBIDDEN_KINDS, scanText } from './public-record-scan.mjs';
import { STAGES, gitDeployTag, imageDeployTag } from './release-record.mjs';

// actions/checkout src/regexp-helper.ts escape(): it prints `git config --unset` value arguments with a backslash before
// every character outside [A-Za-z0-9_].
const regexpEscape = (value) => value.replace(/[^a-zA-Z0-9_]/g, (x) => `\\${x}`);
// A per-job checkout UUID whose last part is digits only (about 0.35% of runs) looks like an account ID.
const NUMERIC_TAIL_UUID = '3f2b8c1e-5a4d-4e7f-9b6a-210987654321';

// Fake values only. Each line must be found as exactly its own kind.
const POSITIVE = {
  'AWS account ID': 'role in account 210987654321 assumed',
  ARN: 'role-to-assume arn:aws:iam::<ACCOUNT_ID>:role/example',
  'AWS unique ID': 'Authenticated as assumedRoleId AROAEXAMPLEFAKEROLEID:GitHubActions',
  'registry host': 'pushed to example.dkr.ecr.ap-northeast-2.amazonaws.com/dormduri/web',
  'managed node or instance ID': 'target mi-0123456789abcdef0 and i-0abc1234def567890',
  'IPv4 address': 'resolved to 203.0.113.17 on port 443',
  'email address': 'contact owner@example.org about this',
  'ACME account URI': 'account https://acme-v02.api.letsencrypt.org/acme/acct/123',
  'activation ID': 'activation 0f8fad5b-d9cb-469f-a165-70867728950e registered',
};

// Values the public records must keep: none of these lines may be reported.
const NEGATIVE = [
  'web: dormduri/web@sha256:785835ea65db4bba6f021acc0f3be91b0fef76a53fe41f8588c6698d2aed0606',
  'source: 81675ef53d91fef89ef118851afe3704498c2ba6',
  // The deploy job prints the SSM document hash without a prefix; a random hash can hold a 12-digit run.
  `document hash matches (ab${'210987654321'}cd${'e'.repeat(48)})`,
  'run: https://github.com/woohyun365/dormduri/actions/runs/41573137218/job/125710567034',
  'image tag deploy-20261027T1530-42 and git tag deploy-web-20261027-42',
  'API stage: git tag deploy-api-20261111-7 (deploy)',
  '  - dormduri/api-migrate@sha256:785835ea65db4bba6f021acc0f3be91b0fef76a53fe41f8588c6698d2aed0606',
  '  - DB migration·role grant·role smoke: 미판정(operator가 host RESULT 줄의 migrateStarted(UTC)를 이 줄에 적고 고친다)',
  'RESULT=succeeded action=deploy migrateStarted=2026-11-20T05:16:21Z',
  '2026-11-03T03:42:19.1234567Z ##[group]Run node infra/user-host/scripts/external-smoke.mjs',
  'nginx:1.31.8-alpine Node 26.13.0 Docker-Buildx 0.38.1 skopeo 1.21.0-dev',
  'uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1',
  'loopback 127.0.0.1 and wildcard 0.0.0.0 bind',
  'GET https://dormduri.com/signup 503 돔두리 — 준비 중 PASS',
  // GitHub runner temp paths and worker IDs are per-job UUIDs, not activation IDs.
  "Temporarily overriding HOME='/home/runner/work/_temp/3f2b8c1e-5a4d-4e7f-9b6a-0c1d2e3f4a5b' before making global git config changes",
  'git config --local includeIf.gitdir:/github/workspace/.git.path /github/runner_temp/git-credentials-3f2b8c1e-5a4d-4e7f-9b6a-0c1d2e3f4a5b.config',
  'Worker ID: {3f2b8c1e-5a4d-4e7f-9b6a-0c1d2e3f4a5b}',
  `git config --local includeIf.gitdir:/home/runner/work/dormduri/dormduri/.git.path /home/runner/work/_temp/git-credentials-${NUMERIC_TAIL_UUID}.config`,
  // The checkout cleanup prints the same temp paths regexp-escaped.
  `[command]/usr/bin/git config --local --unset includeif.gitdir:/home/runner/work/dormduri/dormduri/.git.path ${regexpEscape(`/home/runner/work/_temp/git-credentials-${NUMERIC_TAIL_UUID}.config`)}`,
  `[command]/usr/bin/git config --local --unset includeif.gitdir:/github/workspace/.git.path ${regexpEscape(`/github/runner_temp/git-credentials-${NUMERIC_TAIL_UUID}.config`)}`,
  // The workflow script source prints the registry host template, not a host.
  'echo "::add-mask::$account.dkr.ecr.$AWS_REGION.amazonaws.com"',
  // A masked role ID keeps only the tail after the masked account part.
  'Authenticated as assumedRoleId ***EXAMPLEFAKE:GitHubActions',
  // The CD build generates the Prisma client and prints the baseline migration directory, whose prefix is twelve zeros.
  'Applying migration `000000000000_initial_baseline`',
  '  └─ 000000000000_initial_baseline/',
];

test('every forbidden kind is found by its own pattern and the value is not reported', () => {
  assert.deepEqual(Object.keys(POSITIVE).sort(), FORBIDDEN_KINDS.map(([kind]) => kind).sort());
  for (const [kind, line] of Object.entries(POSITIVE)) {
    const findings = scanText(line, 'fixture');
    assert.deepEqual(
      findings.map((finding) => finding.kind),
      [kind],
      `${kind}: ${JSON.stringify(findings)}`,
    );
    assert.deepEqual(Object.keys(findings[0]).sort(), ['kind', 'line', 'source']);
  }
});

test('digests, commit SHAs, run URLs, deploy tags, timestamps and versions pass', () => {
  for (const line of NEGATIVE) assert.deepEqual(scanText(line), [], line);
});

test('an allowed value does not hide a forbidden value on the same line', () => {
  const line = `${NEGATIVE[0]} from 210987654321.dkr.ecr.ap-northeast-2.amazonaws.com`;
  assert.deepEqual(
    scanText(line)
      .map((finding) => finding.kind)
      .sort(),
    ['AWS account ID', 'registry host'],
  );
});

test('a runner temp path or a registry host template does not hide a real value', () => {
  const runnerPath = '/home/runner/work/_temp/3f2b8c1e-5a4d-4e7f-9b6a-0c1d2e3f4a5b';
  assert.deepEqual(
    scanText(`${runnerPath} activation 0f8fad5b-d9cb-469f-a165-70867728950e`).map((f) => f.kind),
    ['activation ID'],
  );
  assert.deepEqual(
    scanText('/tmp/3f2b8c1e-5a4d-4e7f-9b6a-0c1d2e3f4a5b outside the runner temp').map(
      (f) => f.kind,
    ),
    ['activation ID'],
  );
  const escapedRunnerPath = regexpEscape(
    `/home/runner/work/_temp/git-credentials-${NUMERIC_TAIL_UUID}.config`,
  );
  assert.deepEqual(
    scanText(`${escapedRunnerPath} in account 210987654321`).map((f) => f.kind),
    ['AWS account ID'],
  );
  assert.deepEqual(
    scanText(`${regexpEscape(`/tmp/${NUMERIC_TAIL_UUID}`)} outside the runner temp`).map(
      (f) => f.kind,
    ),
    ['AWS account ID'],
  );
  assert.deepEqual(
    scanText(
      '$account.dkr.ecr.$AWS_REGION.amazonaws.com and 210987654321.dkr.ecr.ap-northeast-2.amazonaws.com',
    )
      .map((f) => f.kind)
      .sort(),
    ['AWS account ID', 'registry host'],
  );
  assert.deepEqual(
    scanText('example.dkr.ecr.$AWS_REGION.amazonaws.com').map((f) => f.kind),
    ['registry host'],
  );
});

// Only the all-zero prefix is a migration name: any other twelve digits before a name stay an account ID, and the allowance
// never hides a real value on the same line.
test('a baseline migration name passes, and only the all-zero prefix does', () => {
  for (const line of [
    'Applying migration `210987654321_initial_baseline`',
    'Applying migration `000000000000_initial_baseline` in account 210987654321',
    // Twelve zeros with no migration name after them are not a migration directory.
    'prefix 000000000000_ with no name',
    // A value stuck to the end of the name stays a value: the name takes no digits.
    'Applying migration `000000000000_initial_baseline_210987654321`',
    'Applying migration `000000000000_x210987654321`',
  ]) {
    assert.deepEqual(
      scanText(line).map((f) => f.kind),
      ['AWS account ID'],
      line,
    );
  }
  assert.deepEqual(
    scanText('migrations 20261125000000_legal_version_model and 000000000000_initial_baseline'),
    [],
  );
});

// The runner prints the per-job service container network `github_network_<32 hex>` and the service container name
// `<32 hex>_<image name with letters and digits only, digest included>_<6 hex>`. Their hex can hold a 12-digit run: the
// 2026-12-03 re-promotion run log had five such lines and no account ID. The image name inside the container name stays
// scanned, so a private registry image keeps its account ID finding.
const RUNNER_HEX = `a${'210987654321'}b3c4d5e6f7a8b9c0d1e`;
const DIGEST_WITH_RUN = `ab${'210987654321'}${'c'.repeat(50)}`;
const RUNNER_NETWORK = `github_network_${RUNNER_HEX}`;
const RUNNER_CONTAINER = `${RUNNER_HEX}_postgres18alpinesha256${DIGEST_WITH_RUN}_4f2a9c`;

test('runner service container network and container names pass, and do not hide an account ID', () => {
  assert.equal(RUNNER_HEX.length, 32);
  assert.equal(DIGEST_WITH_RUN.length, 64);
  for (const line of [
    `##[command]/usr/bin/docker network create --label 4f2a9c ${RUNNER_NETWORK}`,
    `##[command]/usr/bin/docker create --name ${RUNNER_CONTAINER} --label 4f2a9c --network ${RUNNER_NETWORK} --network-alias postgres -p 5432:5432 postgres:18-alpine@sha256:${DIGEST_WITH_RUN}`,
    `${RUNNER_CONTAINER.replace(/sha256[0-9a-f]{64}/u, '')} started`,
    `UNKNOWN STEP\tRemove container network: ${RUNNER_NETWORK}`,
    `##[command]/usr/bin/docker network rm ${RUNNER_NETWORK}`,
  ]) {
    assert.deepEqual(scanText(line), [], line);
  }
  for (const line of [
    // Not the runner shape: digits only, or a hex part of another length.
    'docker network rm github_network_210987654321',
    `docker network rm github_network_${RUNNER_HEX.slice(1)}`,
    'docker create --name 210987654321_postgres18alpine_4f2a9c',
    `docker create --name ${RUNNER_HEX.slice(1)}_postgres18alpine_4f2a9c`,
    // A value next to or stuck to a runner name stays a value.
    `--label 210987654321 --network ${RUNNER_NETWORK}`,
    `--name ${RUNNER_CONTAINER} in account 210987654321`,
    `docker network rm ${RUNNER_NETWORK}210987654321`,
    // A private registry image keeps its account ID inside the container name.
    `docker create --name ${RUNNER_HEX}_210987654321dkrecrapnortheast2amazonawscomdormduriapi_4f2a9c`,
  ]) {
    assert.deepEqual(
      scanText(line).map((f) => f.kind),
      ['AWS account ID'],
      line,
    );
  }
});

// Claude native task ids are crypto.randomUUID() values, so they have the activation ID shape. Plan evidence keeps them in
// the contexts the native helper prints (#1136): a `"taskId"` field (quote-check and settle output, review adjudication
// `reviews[]`, review-run `reviewers[]`), a finding or unjudged id `<id>#<n>`·`<id>#u<n>`, the prompt marker
// `KNU_NATIVE_TASK:<id>:`, the review-run board line `| review-open | <id>[,<id>] |`, a task directory `claude-native/<id>`,
// the helper argument `--task <id>` and the review-packet-open text line ending `\tbasis <id>`. Only those contexts pass: the
// same UUID anywhere else stays an activation ID, and a context never hides a value next to it or stuck to it.
const NATIVE_TASK_ID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const SECOND_TASK_ID = '9b2d4f6a-1c3e-4a5b-8d7f-0e1a2b3c4d5e';
const ACTIVATION_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const PROMPT_DIGEST = `sha256:${'a1'.repeat(32)}`;

const NATIVE_PASS_LINES = [
  `  "taskId": "${NATIVE_TASK_ID}",`,
  `{"taskId":"${NATIVE_TASK_ID}","responseDigest":"${PROMPT_DIGEST}"}`,
  // A task id whose last part is digits only would also look like an account ID.
  `  "taskId": "${NUMERIC_TAIL_UUID}",`,
  `   "id": "${NATIVE_TASK_ID}#u0",`,
  `   "id": "${NATIVE_TASK_ID}#3",`,
  `코드 리뷰 1회차 처분 \`${NATIVE_TASK_ID}#u12\`는 고쳤다`,
  // A sentence may end right after an id.
  `처분 ${NATIVE_TASK_ID}#u3.`,
  `"prompt": "KNU_NATIVE_TASK:${NATIVE_TASK_ID}:${PROMPT_DIGEST}"`,
  `...packet\\n\\nKNU_NATIVE_TASK:${NATIVE_TASK_ID}:${PROMPT_DIGEST}"`,
  `"boardLine": "A4-account-modules | review-open | ${NATIVE_TASK_ID},${SECOND_TASK_ID} | 2026-12-07 15:38 | product-clone"`,
  `session-a | review-open | ${NUMERIC_TAIL_UUID} | 2026-12-07 15:38 | product-clone`,
  `.artifacts/tools/claude-native/${NATIVE_TASK_ID}/completion.json`,
  `.artifacts/state/claude-native/${NUMERIC_TAIL_UUID}/launch.json`,
  `node scripts/htyc.mjs claude:native release --task ${NATIVE_TASK_ID} --ended`,
  `3d2e5cb5-c347bdb8\tclosed\t.plans/README.md,.plans/a-plan.md\tbasis ${NATIVE_TASK_ID}`,
  `3d2e5cb5-c347bdb8\topen\t.plans/README.md\tbasis ${NUMERIC_TAIL_UUID}`,
];

test('native task ids in the helper contexts pass', () => {
  for (const line of NATIVE_PASS_LINES) assert.deepEqual(scanText(line), [], line);
});

// The helper prints lower-case ids; the same lines with an upper-case id are not its output.
test('only the lower-case id the helper prints passes', () => {
  const lines = NATIVE_PASS_LINES.filter((line) => line.includes(NATIVE_TASK_ID));
  assert.ok(lines.length >= 10);
  for (const line of lines) {
    const upper = line.replaceAll(NATIVE_TASK_ID, NATIVE_TASK_ID.toUpperCase());
    assert.deepEqual(
      scanText(upper).map((f) => f.kind),
      ['activation ID'],
      upper,
    );
  }
});

test('a UUID outside the native task contexts stays an activation ID', () => {
  for (const line of [
    `activation ${NATIVE_TASK_ID} registered`,
    `"ActivationId": "${NATIVE_TASK_ID}"`,
    // Another key or a near miss of a context is not a helper context.
    `"subjectTaskId": "${NATIVE_TASK_ID}"`,
    `"taskId": ${NATIVE_TASK_ID}`,
    `${NATIVE_TASK_ID}#u`,
    `${NATIVE_TASK_ID}#u12345`,
    `${NATIVE_TASK_ID}#1a`,
    `KNU_NATIVE_TASK:${NATIVE_TASK_ID}`,
    `| writer-active | ${NATIVE_TASK_ID} | 2026-12-07 15:38 |`,
    `| review-open | ${NATIVE_TASK_ID}`,
    `claude-native-${NATIVE_TASK_ID}`,
    `xclaude-native/${NATIVE_TASK_ID}`,
    `--tasks ${NATIVE_TASK_ID}`,
    `--task-id ${NATIVE_TASK_ID}`,
    `3d2e5cb5-c347bdb8\tclosed\t.plans/README.md\tbasis ${NATIVE_TASK_ID} more`,
    `review basis ${NATIVE_TASK_ID}`,
  ]) {
    assert.deepEqual(
      scanText(line).map((f) => f.kind),
      ['activation ID'],
      line,
    );
  }
});

test('a native task context does not hide a value next to it or stuck to it', () => {
  for (const [line, kinds] of [
    [`"taskId": "${NATIVE_TASK_ID}", "activationId": "${ACTIVATION_ID}"`, ['activation ID']],
    [`${NATIVE_TASK_ID}#u0 ${ACTIVATION_ID}`, ['activation ID']],
    [`--task ${NATIVE_TASK_ID} in account 210987654321`, ['AWS account ID']],
    [`claude-native/${NATIVE_TASK_ID}/210987654321`, ['AWS account ID']],
    [
      `s | review-open | ${NATIVE_TASK_ID} | 2026-12-07 15:38 | ${ACTIVATION_ID}`,
      ['activation ID'],
    ],
    [`${NATIVE_TASK_ID}#u210987654321`, ['AWS account ID', 'activation ID']],
    [`KNU_NATIVE_TASK:${NATIVE_TASK_ID}:203.0.113.17`, ['IPv4 address']],
    // A value stuck right after an id number keeps the id out of the context, so neither is removed.
    [`${NATIVE_TASK_ID}#203.0.113.17`, ['IPv4 address', 'activation ID']],
    [`${NATIVE_TASK_ID}#1@example.org`, ['activation ID', 'email address']],
    [`${ACTIVATION_ID}\tclosed\t.plans/README.md\tbasis ${NATIVE_TASK_ID}`, ['activation ID']],
  ]) {
    assert.deepEqual(
      scanText(line)
        .map((f) => f.kind)
        .sort(),
      kinds,
      line,
    );
  }
});

test('findings carry the source and the line number', () => {
  const findings = scanText(['ok', POSITIVE['IPv4 address']].join('\n'), 'release.md');
  assert.deepEqual(findings, [{ kind: 'IPv4 address', source: 'release.md', line: 2 }]);
});

// The record helper's Release tags and image deploy tags are allowed values of their own (production-api-baseline D-AB12):
// a new stage needs its tag in the scanner, and the allowance never hides a forbidden value next to it.
test('every stage tag the record helper makes is an allowed value, and only that shape is', () => {
  const date = new Date('2026-11-11T15:30:00Z');
  const removed = (text) =>
    ALLOWED_VALUES.reduce((cleaned, [, pattern]) => cleaned.replace(pattern, ''), text) === '';
  assert.ok(Object.keys(STAGES).length >= 2);
  for (const stage of Object.keys(STAGES)) {
    const tag = gitDeployTag(date, 123, stage);
    assert.equal(removed(tag), true, `${tag} is an allowed git deploy tag`);
  }
  assert.equal(removed(imageDeployTag(date, 123)), true);
  for (const tag of ['deploy-admin-20261111-7', 'deploy-api-2026111-7', 'deploy-api-20261111']) {
    assert.equal(removed(tag), false, `${tag} is not a stage tag`);
  }
  for (const line of [
    'git tag deploy-api-20261111-7 in account 210987654321',
    'git tag deploy-api-210987654321-7',
    'dormduri/api@sha256:785835ea65db4bba6f021acc0f3be91b0fef76a53fe41f8588c6698d2aed0606 at 203.0.113.17',
  ]) {
    assert.equal(scanText(line).length, 1, line);
  }
});
