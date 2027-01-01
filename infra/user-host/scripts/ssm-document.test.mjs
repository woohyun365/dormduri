import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'vitest';

import { WEB_TRANSIT } from './compose-contract.mjs';
import {
  ACTIONS,
  API_DOCUMENT_NAME,
  API_DOCUMENT_PATH,
  buildApiDocument,
  buildDocument,
  buildHostToolsDocument,
  buildSesCredentialsDocument,
  buildSyntheticAccountDocument,
  DIGEST_PATTERN,
  DOCUMENT_NAME,
  DOCUMENT_PATH,
  DOCUMENT_SIZE_LIMIT,
  externalImageReferences,
  HOST_TOOLS_DOCUMENT_NAME,
  HOST_TOOLS_DOCUMENT_PATH,
  readApiSources,
  readHostToolsSources,
  readSesCredentialsSources,
  readSources,
  readSyntheticAccountSources,
  SES_CREDENTIALS_DOCUMENT_NAME,
  SES_CREDENTIALS_DOCUMENT_PATH,
  sha256,
  stripCommentLines,
  SYNTHETIC_ACCOUNT_ACTIONS,
  SYNTHETIC_ACCOUNT_DOCUMENT_NAME,
  SYNTHETIC_ACCOUNT_DOCUMENT_PATH,
  SYNTHETIC_ACCOUNT_EMAIL_PATTERN,
  SYNTHETIC_ACCOUNT_HASH_PATTERN,
  SYNTHETIC_ACCOUNT_SLOTS,
} from './ssm-document.mjs';
import { PAGE_TITLES, previousTitleFormat } from './ingress-smoke.mjs';

const repoRoot = resolve(import.meta.dirname, '../../..');
const load = (path) => {
  const committed = readFileSync(resolve(repoRoot, path), 'utf8');
  const document = JSON.parse(committed);
  const lines = document.mainSteps[0].inputs.runCommand;
  return { committed, document, lines, body: lines.join('\n') };
};
const web = load(DOCUMENT_PATH);
const api = load(API_DOCUMENT_PATH);
const hostTools = load(HOST_TOOLS_DOCUMENT_PATH);
// The first non-comment line matching a pattern.
const firstLine = (lines, pattern) =>
  lines.findIndex((line) => !/^\s*#/u.test(line) && pattern.test(line));
const functionBody = (body, name) => {
  const match = new RegExp(`^${name}\\(\\) \\{\\n([\\s\\S]*?)^\\}`, 'mu').exec(body);
  assert.ok(match, `${name} is defined`);
  return match[1];
};
const caseBody = (body, name) => {
  const match = new RegExp(`^  ${name}\\)\\n([\\s\\S]*?)^    ;;`, 'mu').exec(body);
  assert.ok(match, `${name} case`);
  return match[1];
};

test('the committed documents are the generator output of their sources and fit the SSM size limit', () => {
  assert.equal(web.committed, buildDocument(readSources(repoRoot)));
  assert.equal(api.committed, buildApiDocument(readApiSources(repoRoot)));
  // Systems Manager quotas, Documents: "Document size 64 KB per document".
  assert.equal(DOCUMENT_SIZE_LIMIT, 65536);
  for (const { committed } of [web, api])
    assert.ok(Buffer.byteLength(committed) <= DOCUMENT_SIZE_LIMIT);
  assert.equal(DOCUMENT_NAME, 'dormduri-web-deploy');
  assert.equal(API_DOCUMENT_NAME, 'dormduri-api-deploy');
});

// API 묶음은 관측 설정 image digest를 함께 받는다(production-api-baseline D-AB14).
// 관측 image 판은 관측 설정 image의 판 조각(infra/observability/compose.images.yml)이 싣는다. document가 판을 담으면 Renovate 관측
// image PR이 생성본을 다시 만들지 않아 CI infra test(`infra-tests` 행)에서 실패한다(#1048, 저장소 구조 Phase S5b).
test('the deploy documents carry no external image pin and the observability pins ride in the config image', () => {
  for (const [name, { body }] of Object.entries({ web, api })) {
    assert.deepEqual(externalImageReferences(body), [], `${name} document`);
  }
  const fragment = readFileSync(resolve(repoRoot, 'infra/user-host/api/compose.yml'), 'utf8');
  assert.deepEqual(externalImageReferences(fragment), []);
  const pins = readFileSync(resolve(repoRoot, 'infra/observability/compose.images.yml'), 'utf8');
  assert.equal(externalImageReferences(pins).length, 6);
  assert.match(
    readFileSync(resolve(repoRoot, 'infra/observability/Dockerfile'), 'utf8'),
    /^COPY compose\.images\.yml \/dormduri-observability\/$/mu,
  );
  // 판 조각의 판은 document 생성 입력 어디에도 없으니 판을 바꿔도 생성본이 그대로다. 판 문자열을 파일에서 읽어
  // Renovate가 판을 올려도 같은 뜻으로 돈다(특정 판을 적은 정규식은 판이 오르면 대상이 사라져 실패했다, #1245).
  const apiSources = Object.values(readApiSources(repoRoot)).join('\n');
  for (const pin of externalImageReferences(pins))
    assert.equal(apiSources.includes(pin), false, pin);
  assert.equal(buildApiDocument(readApiSources(repoRoot)), api.committed);
  assert.deepEqual(
    externalImageReferences('image: nginx:1.31.10-alpine@sha256:' + 'a'.repeat(64)),
    [`nginx:1.31.10-alpine@sha256:${'a'.repeat(64)}`],
  );
});

test('each document takes only the action and its image digests, each validated by SSM before the script runs', () => {
  for (const [{ document }, digests] of [
    [web, ['ingressDigest', 'webDigest']],
    [api, ['apiDigest', 'apiMigrateDigest', 'observabilityConfigDigest']],
  ]) {
    assert.equal(document.schemaVersion, '2.2');
    assert.deepEqual(Object.keys(document.parameters).sort(), ['action', ...digests]);
    for (const parameter of Object.values(document.parameters)) {
      assert.equal(parameter.type, 'String');
      // ENV_VAR keeps parameter values out of the script text, so a value cannot become shell syntax.
      assert.equal(parameter.interpolationType, 'ENV_VAR');
      assert.equal(parameter.default, undefined);
    }
    assert.deepEqual(document.parameters.action.allowedValues, [...ACTIONS]);
    for (const name of digests)
      assert.equal(document.parameters[name].allowedPattern, DIGEST_PATTERN);
  }
  assert.deepEqual(ACTIONS, ['deploy', 'rollback', 'maintenance']);
  assert.equal(DIGEST_PATTERN, '^sha256:[a-f0-9]{64}$');
  const pattern = new RegExp(DIGEST_PATTERN, 'u');
  assert.ok(pattern.test(`sha256:${'a'.repeat(64)}`));
  for (const rejected of [
    `sha256:${'a'.repeat(63)}`,
    `sha256:${'A'.repeat(64)}`,
    `sha256:${'a'.repeat(64)};id`,
    'latest',
  ]) {
    assert.equal(pattern.test(rejected), false, rejected);
  }
});

test('each document runs one shell step on Linux and never takes free-form commands', () => {
  for (const [{ document, body }, inputs] of [
    [web, ['SSM_action', 'SSM_ingressDigest', 'SSM_webDigest']],
    [api, ['SSM_action', 'SSM_apiDigest', 'SSM_apiMigrateDigest', 'SSM_observabilityConfigDigest']],
  ]) {
    assert.equal(document.mainSteps.length, 1);
    assert.equal(document.mainSteps[0].action, 'aws:runShellScript');
    assert.deepEqual(document.mainSteps[0].precondition, {
      StringEquals: ['platformType', 'Linux'],
    });
    assert.doesNotMatch(body, /\{\{|\}\}/u);
    assert.deepEqual([...new Set(body.match(/\bSSM_[A-Za-z]+/gu))].sort(), inputs);
    assert.doesNotMatch(body, /\beval\b|bash -c|sh -c/u);
    assert.match(body, /^case "\$\{action\}" in deploy \| rollback \| maintenance\) ;; \*\)$/mu);
  }
});

test('each script rejects input and takes the shared host lock before it touches Docker, AWS or the host state', () => {
  for (const [{ lines }, digestCheck] of [
    [
      web,
      /^if ! \[\[ \$\{web\} =~ \$\{digest_re\} && \$\{ingress\} =~ \$\{digest_re\} \]\]; then$/u,
    ],
    [
      api,
      /^if ! \[\[ \$\{api\} =~ \$\{digest_re\} && \$\{api_migrate\} =~ \$\{digest_re\} && \$\{obs\} =~ \$\{digest_re\} \]\]; then$/u,
    ],
  ]) {
    const actionCheck = firstLine(lines, /^case "\$\{action\}" in deploy/u);
    const digest = firstLine(lines, digestCheck);
    const lock = firstLine(lines, /^if ! flock -n 9; then$/u);
    const firstSideEffect = Math.min(
      ...[
        /\bdocker\b/u,
        /\baws (?:sts|ecr|secretsmanager)\b/u,
        /^\s*(?:registry_init|adopt_legacy_web_records|ensure_api_transit)$/u,
        /record_put "/u,
        /cat >"\$\{(?:new_dir|tools)\}/u,
      ]
        .map((pattern) => firstLine(lines, pattern))
        .filter((index) => index >= 0),
    );
    assert.ok(actionCheck >= 0 && digest > actionCheck && lock > digest, 'validation, then lock');
    assert.ok(lock < firstSideEffect, 'the lock comes before Docker, AWS and state writes');
    assert.equal(lines[lock + 1].trim(), 'echo "RESULT=locked action=${action}"');
    assert.equal(lines[lock + 2].trim(), 'exit 75');
    // Both documents share one host lock file.
    assert.equal(lines[firstLine(lines, /^exec 9>"\$\{state\}\/lock"$/u) + 1], lines[lock]);
  }
  for (const { body } of [web, api]) assert.match(body, /^state=\$\{base\}\/state$/mu);
});

test('the documents carry their fragments and the shared library, and keep registry output in the root-only host log', () => {
  const webSources = readSources(repoRoot);
  const apiSources = readApiSources(repoRoot);
  // 원본은 주석 줄만 떼고 담는다(document 크기 한도, 주석 아닌 줄은 그대로).
  const embedded = (text) => stripCommentLines(text).trimEnd();
  assert.ok(web.body.includes(embedded(webSources.compose)), 'web fragment is embedded verbatim');
  assert.ok(api.body.includes(embedded(apiSources.compose)), 'API fragment is embedded verbatim');
  // secret 설치 도구 둘은 host 도구 document가 원본 바이트 그대로 담고, API document는 본문 없이 sha256만 담아 대조한다.
  assert.ok(
    hostTools.body.includes(`<<'PY'\n${apiSources.secretBundle}PY\n`),
    'secret installer is embedded byte for byte',
  );
  assert.ok(
    hostTools.body.includes(`<<'JSON'\n${apiSources.contract}JSON\n`),
    'secret contract is embedded byte for byte',
  );
  assert.ok(!api.body.includes(embedded(apiSources.secretBundle)), 'no installer copy');
  assert.ok(!api.body.includes(apiSources.contract.trimEnd()), 'no contract copy');
  for (const [source, name] of [
    [apiSources.secretBundle, 'secret_bundle.py'],
    [apiSources.contract, 'secret-mount.contract.json'],
  ]) {
    assert.ok(api.lines.includes(`${sha256(source)}  \${tools}/${name}`), name);
    assert.ok(hostTools.lines.includes(`${sha256(source)}  \${tools}/${name}.tmp`), name);
  }
  for (const { body } of [web, api]) {
    assert.ok(body.includes(embedded(webSources.lib)), 'the shared library is embedded verbatim');
    assert.match(body, /^project=dormduri-web$/mu);
    // Every compose call goes through run_compose with the one project name.
    assert.match(body, /^  set -- docker compose -p "\$\{project\}" "\$@"\n/mu);
    assert.match(body, /^  "\$@" >>"\$\{log\}" 2>&1\n\}$/mu);
    assert.equal(body.match(/docker compose /gu).length, 1, 'one compose call site');
    assert.doesNotMatch(body, /run_compose[^\n]* down\b/u, 'no project-wide down');
    const lines = body.split('\n');
    // Standard output goes to SSM results that the deploy role reads: only RESULT lines and digests, never the registry.
    const writers = lines.filter((item) => /^\s*(?:echo|printf|say|fail)\b/u.test(item));
    assert.ok(
      writers.some((line) => /^\s*say\b/u.test(line)),
      'say lines are covered',
    );
    for (const line of writers) assert.doesNotMatch(line, /registry|account|\$\(ref\b/u, line);
  }
  // documentSource is the hash of the sources, so the host record names the source of each release.
  assert.match(
    web.body,
    new RegExp(`^document_source=${sha256(JSON.stringify(webSources))}$`, 'mu'),
  );
  assert.match(
    api.body,
    new RegExp(`^document_source=${sha256(JSON.stringify(apiSources))}$`, 'mu'),
  );
});

test('the generator refuses bodies that would change meaning inside SSM or a heredoc', () => {
  const script =
    'a\n#__USER_HOST_LIB__\ndocument_source=__DOCUMENT_SOURCE_SHA256__\n#__COMPOSE_YML__\nb\n';
  const ok = { script, lib: 'lib', compose: 'x: 1\n' };
  assert.throws(() => buildDocument({ ...ok, script: 'no marker' }), /marker/u);
  assert.throws(() => buildDocument({ ...ok, script: `${script}${script}` }), /marker/u);
  assert.throws(() => buildDocument({ ...ok, compose: 'x: 1\nCOMPOSE\n' }), /heredoc terminator/u);
  assert.throws(() => buildDocument({ ...ok, lib: 'echo {{ action }}' }), /SSM parameter syntax/u);
  assert.match(buildDocument(ok), /"runCommand": \[\n\s+"a",\n\s+"lib",\n/u);
  const digests = '__SECRET_BUNDLE_SHA256__\n__SECRET_CONTRACT_SHA256__\n';
  const tools = { secretBundle: 'print(1)\n', contract: '{}\n' };
  const apiOk = { ...ok, script: `${script}${digests}`, ...tools };
  assert.match(buildApiDocument(apiOk), new RegExp(`"${sha256(tools.secretBundle)}"`, 'u'));
  assert.throws(() => buildApiDocument({ ...apiOk, script }), /__SECRET_BUNDLE_SHA256__ marker/u);
  const hostToolsOk = {
    script: `document_source=__DOCUMENT_SOURCE_SHA256__\n#__SECRET_BUNDLE_PY__\n#__SECRET_CONTRACT_JSON__\n${digests}`,
    ...tools,
  };
  assert.match(buildHostToolsDocument(hostToolsOk), /"print\(1\)"/u);
  assert.throws(
    () => buildHostToolsDocument({ ...hostToolsOk, secretBundle: 'print(1)\nPY\n' }),
    /heredoc terminator line PY/u,
  );
  assert.throws(
    () => buildHostToolsDocument({ ...hostToolsOk, contract: '{}\nJSON\n' }),
    /heredoc terminator line JSON/u,
  );
  // A `$` sequence in a source stays literal (String.replace patterns are not applied).
  assert.match(buildDocument({ ...ok, lib: 'echo "$\'" "$&"' }), /echo \\"\$'\\" \\"\$&\\"/u);
});

// The host smoke inside the web document checks the screen name inside the static page titles. Their source is the
// page files, so a changed screen name must fail here, not on the host after the document is created. The smoke must
// not expect the brand or separator: a rollback starts an older pair whose ingress image carries its own title form
// (the deploy path harness rolls back to a pair with the previous form).
test('the web host smoke expects the screen names of the static page files, not their title form', () => {
  const calls = (source) =>
    [...source.matchAll(/page_ok (\S+) (\d{3})(?: '([^']*)')?/gu)].map(
      ([, path, code, screen]) => ({
        path,
        code,
        screen: screen ?? null,
      }),
    );
  const screenOf = (title) => {
    const match = /^돔두리 \| (.+)$/u.exec(title);
    assert.ok(match, title);
    return match[1];
  };
  assert.deepEqual(calls(functionBody(web.body, 'smoke_serving')), [
    { path: '/', code: '200', screen: null },
    { path: '/privacy', code: '200', screen: null },
    { path: '/terms', code: '200', screen: null },
    { path: '/main', code: '503', screen: screenOf(PAGE_TITLES.comingSoon) },
    { path: '/__smoke_not_allowed', code: '404', screen: screenOf(PAGE_TITLES.notFound) },
  ]);
  assert.deepEqual(calls(functionBody(web.body, 'smoke_maintenance')), [
    { path: '/', code: '503', screen: screenOf(PAGE_TITLES.maintenance) },
    { path: '/privacy', code: '503', screen: screenOf(PAGE_TITLES.maintenance) },
  ]);
  for (const title of [PAGE_TITLES.comingSoon, PAGE_TITLES.notFound, PAGE_TITLES.maintenance]) {
    assert.ok(previousTitleFormat(title).includes(screenOf(title)), title);
  }
});

// The page check itself, run from the generated document with a stand-in curl: the expected screen name passes in the
// current and the previous title form, and another screen's title, a page without a title or another status fails.
test('the host smoke page check takes the screen name in either title form and rejects anything else', () => {
  const pageOk = `page_ok() {\n${functionBody(web.body, 'page_ok')}}`;
  const script = [
    'set -u',
    'host=dormduri.com',
    'curl() {',
    '  local out=/dev/null',
    '  while [ $# -gt 0 ]; do case "$1" in -o) out=$2; shift 2 ;; *) shift ;; esac; done',
    '  printf "%s" "${STUB_BODY}" >"${out}"',
    '  printf "%s" "${STUB_STATUS}"',
    '}',
    pageOk,
    'page_ok "$@"',
  ].join('\n');
  const run = (status, body, args) =>
    spawnSync('bash', ['-c', script, 'page_ok', ...args], {
      env: { PATH: process.env.PATH, STUB_STATUS: status, STUB_BODY: body },
      encoding: 'utf8',
    }).status;
  const page = (title) => `<!doctype html><html><head><title>${title}</title></head></html>`;
  const comingSoon = ['/main', '503', '준비 중'];
  assert.equal(run('503', page(PAGE_TITLES.comingSoon), comingSoon), 0, 'current form');
  assert.equal(
    run('503', page(previousTitleFormat(PAGE_TITLES.comingSoon)), comingSoon),
    0,
    'previous form',
  );
  assert.equal(
    run('503', page(previousTitleFormat(PAGE_TITLES.maintenance)), ['/', '503', '점검 중']),
    0,
    'previous form of the maintenance page',
  );
  assert.equal(run('503', page(PAGE_TITLES.maintenance), comingSoon), 1, "another screen's title");
  assert.equal(
    run('503', page(PAGE_TITLES.unavailable), comingSoon),
    1,
    "another 503 screen's title",
  );
  assert.equal(run('503', '<!doctype html><html><head></head></html>', comingSoon), 1, 'no title');
  assert.equal(run('404', page(PAGE_TITLES.comingSoon), comingSoon), 1, 'another status');
  assert.equal(run('200', '<!doctype html>', ['/', '200']), 0, 'status only');
  assert.equal(run('500', '<!doctype html>', ['/', '200']), 1, 'status only, another status');
});

// A successful rollback must not leave the release it rolled away from as the next rollback target.
test('a successful rollback clears previous instead of recording the rolled-back release', () => {
  for (const [{ body }, state] of [
    [web, 'web_state'],
    [api, 'api_state'],
  ]) {
    const rollback = caseBody(body, 'rollback');
    assert.doesNotMatch(rollback, new RegExp(`record_put "\\$\\{${state}\\}/previous"`, 'u'));
    assert.match(rollback, new RegExp(`rm -f [^\\n]*"\\$\\{${state}\\}/previous"`, 'u'));
  }
});

test('web bundle calls name only web bundle services and keep the old web network definition untouched', () => {
  const calls = [...web.body.matchAll(/run_compose ([^\n|]*)/gu)].map((match) => match[1]);
  assert.ok(calls.length >= 4);
  for (const call of calls) {
    if (/^"\$@"|^\$/u.test(call)) continue;
    assert.doesNotMatch(call, /\bapi\b|\bmigrate\b/u, call);
  }
  assert.match(functionBody(web.body, 'enter_maintenance'), /run_compose stop web ingress/u);
  assert.match(functionBody(web.body, 'enter_maintenance'), /run_compose rm -f web ingress/u);
  // `--remove-orphans` only when both fragments are passed.
  assert.match(functionBody(web.body, 'start_record'), /run_compose up -d \$\(orphan_flag\) /u);
});

test('the API document guards the web record, fetches secrets only through a pipe and orders migrate before rollout', () => {
  const lines = api.lines;
  const guard = firstLine(
    lines,
    /record_is_current_format "\$\{web_record\}" \|\| fail web-record-legacy 2/u,
  );
  const fetch = firstLine(lines, /aws secretsmanager get-secret-value/u);
  const registry = firstLine(lines, /^registry_init$/u);
  assert.ok(guard >= 0 && guard < registry && guard < fetch, 'the web record guard comes first');
  // Secret values never sit in a shell variable or argument: the JSON goes from the CLI straight into python3.
  assert.doesNotMatch(api.body, /=\$\(aws secretsmanager|=\$\(secret_json/u);
  assert.match(api.body, /secret_json "\$\{runtime_secret\}" \| secret_py install /u);
  assert.match(api.body, /secret_json "\$\{migration_secret\}" \\\n\s+\| secret_py extract /u);
  assert.match(api.body, /^runtime_secret=\/dormduri\/production\/api\/runtime$/mu);
  assert.match(api.body, /^migration_secret=\/dormduri\/production\/api\/migration$/mu);
  const migrate = functionBody(api.body, 'run_migrate');
  assert.match(migrate, /for step in migrate reference grant smoke outbox; do/u);
  // A migrate image built before the reference step has no SQL: the probe's exit 42 skips the step, any other failure aborts it.
  assert.match(
    migrate,
    /--entrypoint sh migrate -c \\\n\s+'test -f \/app\/reference-seed\/reference-seed\.sql \|\| exit 42' \|\| rc=\$\?/u,
  );
  assert.match(migrate, /\[ "\$\{rc\}" = 0 \] \|\| abort reference/u);
  assert.match(migrate, /run_compose --profile migrate run --rm --no-deps migrate "\$\{step\}"/u);
  const rollout = functionBody(api.body, 'rollout_record');
  const stop = rollout.indexOf('run_compose stop api');
  const remove = rollout.indexOf('run_compose rm -f api');
  const start = rollout.indexOf('run_compose up -d --no-deps --wait');
  assert.ok(
    stop >= 0 && stop < remove && remove < start,
    'the old API stops before the new one starts',
  );
  assert.match(rollout, /host_smoke$/mu);
  const deploy = caseBody(api.body, 'deploy');
  assert.ok(
    deploy.indexOf('run_migrate') < deploy.indexOf('rollout_record'),
    'migrate before rollout',
  );
  assert.doesNotMatch(caseBody(api.body, 'rollback'), /run_migrate/u, 'rollback skips migrate');
  assert.match(
    caseBody(api.body, 'rollback'),
    /install_runtime_secret/u,
    'rollback re-fetches the secret',
  );
  // The host smoke reaches the private listener from inside the Web container, not a container on the Web transit.
  assert.match(functionBody(api.body, 'host_smoke'), /run_compose exec -T web node -e /u);
  assert.doesNotMatch(api.body, /docker run\b/u);
});

// 무중단 전환의 순서와, 요청이 갈 곳을 바꾸는 자리가 하나라는 것. 실제 실행은 document-harness/api-rollout.sh가 본다.
test('the API rolling switch keeps the old API until the new one answers, runs the jobs and is recorded', () => {
  const roll = functionBody(api.body, 'roll_api');
  const steps = [
    'pin-current route_api "${old_name}"',
    'start start_beside',
    'direct-smoke direct_smoke',
    'hand-over hand_over_jobs',
    'switch route_api "${new_name}"',
    'host-smoke host_smoke',
    'switch-back route_api "${old_name}"',
    'remove-new remove_api_except "${old_id}"',
  ].map((step) => roll.indexOf(`rollout_step ${step}`));
  assert.ok(steps[0] >= 0, 'the switch starts by pinning the running API');
  assert.deepEqual(
    steps,
    [...steps].sort((a, b) => a - b),
  );
  // An unconfirmed way back leaves both containers.
  assert.match(roll, /rollout_step switch-back route_api "\$\{old_name\}" \|\| return 3$/mu);
  assert.match(
    functionBody(api.body, 'start_beside'),
    /run_compose up -d --no-deps --no-recreate --scale api=2 --wait --wait-timeout 180 api \|\| return 1/u,
  );
  // The stop-first order leaves the running API alone until the default route is confirmed.
  const replace = functionBody(api.body, 'replace_api');
  assert.ok(
    replace.indexOf('rollout_step default-route route_api api || return 2') <
      replace.indexOf('rollout_record "$1"'),
  );

  const deploy = caseBody(api.body, 'deploy');
  const rollback = caseBody(api.body, 'rollback');
  for (const body of [deploy, rollback]) {
    const order = [
      'settle_api',
      'install_runtime_secret',
      'replace_api',
      'record_put "${api_state}/current"',
      'activate_secret',
      'retire_old_api',
      'observability_up',
    ].map((call) => body.indexOf(call));
    assert.ok(order[0] >= 0, 'a cut deploy is settled first');
    assert.deepEqual(
      order,
      [...order].sort((a, b) => a - b),
    );
  }
  assert.ok(deploy.indexOf('settle_api') < deploy.indexOf('run_migrate'));

  // The old API stops only after the longest request of the private listener has ended.
  const retire = functionBody(api.body, 'retire_old_api');
  const wait = Number(/^\s*sleep (\d+)$/mu.exec(retire)?.[1]);
  const proxyApi = readFileSync(
    resolve(repoRoot, 'infra/user-host/ingress/snippets/proxy-api.conf'),
    'utf8',
  );
  const longest = Number(/^proxy_read_timeout (\d+)s;$/mu.exec(proxyApi)?.[1]);
  assert.ok(wait >= longest + 5, `${wait}s covers ${longest}s`);
  assert.ok(retire.indexOf('sleep') < retire.indexOf('remove_api'));
});

test('one function changes where the ingress sends API requests, and a signal never comes from docker kill', () => {
  const occurrences = (pattern) => [...api.body.matchAll(pattern)].length;
  // Every reload sits in route_api, after a config test and before the answer of the confirm listener.
  assert.equal(occurrences(/nginx -s reload/gu), 1);
  const route = functionBody(api.body, 'route_api');
  const order = ['nginx -t', 'nginx -s reload', '/__ingress/api-upstream'].map((part) =>
    route.indexOf(part),
  );
  assert.ok(order[0] >= 0 && order[0] < order[1] && order[1] < order[2]);
  // The file is written in write_route only; besides route_api, only the clean-up at the end of a run calls it.
  assert.deepEqual(
    api.lines
      .filter((line) => /(?:>|mv |rm ).*upstream_file/u.test(line))
      .map((line) => line.trim()),
    ['rm -f "${upstream_file}"', '&& mv -f "${base}/mode/.api-upstream.tmp" "${upstream_file}"'],
  );
  const calls = (name) => functionBody(api.body, name).match(/\bwrite_route\b/gu)?.length ?? 0;
  assert.equal(occurrences(/\bwrite_route\b/gu), 1 + calls('route_api') + calls('finish_route'));
  assert.doesNotMatch(functionBody(api.body, 'finish_route'), /reload/u);
  // docker kill marks the container as stopped by hand, so its restart policy no longer brings it back.
  assert.doesNotMatch(api.body, /docker (?:container )?kill|run_compose kill/u);
  assert.match(
    functionBody(api.body, 'hand_over_jobs'),
    /docker exec "\$\{old_id\}" node -e 'process\.kill\(1, "SIGUSR2"\)'/u,
  );
});

// 작업 잠금 표지는 image에 있다. compose에 두면 옛 image를 새 조각으로 띄울 때 잠금을 모르는 API가 표지를 갖는다.
test('the background job lock label belongs to the runtime image, and the document reads the same label and mount', () => {
  const label = 'dormduri.api.background-job-lock';
  const dockerfile = readFileSync(resolve(repoRoot, 'apps/api/docker/Dockerfile'), 'utf8');
  const stages = dockerfile
    .split(/^(?=FROM )/mu)
    .filter((stage) => stage.includes(`LABEL ${label}`));
  assert.equal(stages.length, 1);
  assert.match(stages[0], /^FROM \S+ AS runtime$/mu);
  assert.match(stages[0], new RegExp(`^LABEL ${label.replaceAll('.', '\\.')}=1$`, 'mu'));
  const { compose } = readApiSources(repoRoot);
  assert.doesNotMatch(compose, /background-job-lock/u);
  assert.ok(functionBody(api.body, 'choose_order').includes(`"${label}": "1"`));
  assert.ok(functionBody(api.body, 'read_api_containers').includes(`"${label}"`));
  // The document tells the containers apart by the secret release each one mounts.
  assert.match(compose, /^\s*target: \/run\/secrets\/dormduri-api$/mu);
  assert.ok(
    functionBody(api.body, 'read_api_containers').includes(
      '"Destination"] == "/run/secrets/dormduri-api"',
    ),
  );
  // The signal the document sends is the one the API listens to, and the metric it waits for exists.
  assert.match(
    readFileSync(
      resolve(repoRoot, 'apps/api/src/platform/background-jobs/hand-over-signal.ts'),
      'utf8',
    ),
    /'SIGUSR2'/u,
  );
  assert.match(
    readFileSync(
      resolve(
        repoRoot,
        'apps/api/src/platform/background-jobs/background-job-metric.definitions.ts',
      ),
      'utf8',
    ),
    /'api_background_job_lock_held'/u,
  );
});

// 관측 단계는 current 갱신 뒤 같은 SSM step 안에서 돈다. network를 쓰는 호출(설정 image·upstream image 받기, 관측 secret, up)은
// step 상한보다 60초 이른 obs_deadline 안의 timeout으로만 실행해 RESULT 줄과 기록 정리가 step 안에 끝난다.
test('the API observability step bounds its network calls inside the document step timeout', () => {
  const timeout = Number(api.document.mainSteps[0].inputs.timeoutSeconds);
  const deadline = Number(/^obs_deadline=(\d+)$/mu.exec(api.body)?.[1]);
  assert.ok(deadline > 0 && deadline + 60 <= timeout, 'obs_deadline leaves 60 seconds of the step');
  assert.match(functionBody(api.body, 'obs_within'), /timeout -k 10 "\$\{obs_left\}" "\$@"/u);
  assert.match(
    functionBody(api.body, 'obs_compose'),
    /compose_limit=\$\{obs_left\} run_compose "\$@"/u,
  );
  const fill = functionBody(api.body, 'fill_obs_config');
  const secrets = functionBody(api.body, 'write_obs_secrets');
  const up = functionBody(api.body, 'observability_up');
  assert.match(fill, /obs_within config-pull docker pull -q /u);
  assert.match(secrets, /obs_within secret-fetch aws secretsmanager get-secret-value /u);
  // upstream 관측 image는 관측 설정 image의 판 조각이 정하고 관측 service는 `observability` profile에만 있다.
  assert.match(
    up,
    /obs_compose image-pull -f "\$\{pins\}" --profile observability pull -q --policy missing \$\{obs_services\}/u,
  );
  assert.match(
    up,
    /obs_compose up -f "\$\{pins\}" --profile observability up -d --no-deps --force-recreate --pull never --wait \\\n\s*--wait-timeout 120 /u,
  );
  assert.doesNotMatch(
    `${fill}\n${secrets}\n${up}`,
    /\brun_compose\b|^\s*docker pull|secret_json/mu,
  );
  // compose_limit은 관측 단계만 쓴다(Web document와 API rollout은 상한 없이 run_compose를 부른다).
  assert.equal(api.body.match(/compose_limit=/gu).length, 1);
  assert.doesNotMatch(web.body, /compose_limit=/u);
});

// 주석 줄을 떼어도 뜻이 같아야 한다: shell heredoc 본문, Python 여러 줄 문자열, YAML block scalar 안에는 `#`로 시작하는 줄이 없다.
// `#!`와 `#__X__` marker는 남긴다.
test('stripping comment lines removes only comments from the embedded sources', () => {
  assert.equal(
    stripCommentLines(
      '#!/bin/bash\n# note\n  # indented\n#__COMPOSE_YML__\necho "#kept"\nx=1 # tail\n',
    ),
    '#!/bin/bash\n#__COMPOSE_YML__\necho "#kept"\nx=1 # tail\n',
  );
  const webSources = readSources(repoRoot);
  const apiSources = readApiSources(repoRoot);
  const comment = /^\s*#(?!!|__[A-Z_]+__$)/u;
  for (const [name, text] of [
    ['web script', webSources.script],
    ['API script', apiSources.script],
    ['API rollout', apiSources.rollout],
    ['shared library', webSources.lib],
  ]) {
    let terminator = null;
    for (const line of text.split('\n')) {
      if (terminator) {
        if (line === terminator) terminator = null;
        else assert.doesNotMatch(line, comment, `${name}: a heredoc body line starts with #`);
        continue;
      }
      terminator = /<<-?'?([A-Z_]+)'?\s*$/u.exec(line)?.[1] ?? null;
    }
    assert.equal(terminator, null, `${name}: heredoc is closed`);
  }
  let inString = false;
  for (const line of apiSources.secretBundle.split('\n')) {
    if (inString) assert.doesNotMatch(line, comment, 'a Python string line starts with #');
    if ((line.match(/"""/gu) ?? []).length % 2 === 1) inString = !inString;
  }
  for (const compose of [webSources.compose, apiSources.compose])
    assert.doesNotMatch(compose, /:\s*[|>][-+0-9]*\s*$/mu, 'no YAML block scalar');
});

// 합성 계정 one-off document(auth e2e verification D-AEV5): Owner가 보내는 document이고 비밀번호 원문을 받지 않는다.
const synthetic = load(SYNTHETIC_ACCOUNT_DOCUMENT_PATH);

test('the synthetic account document is the generator output and takes only the action, slot, address and hash', () => {
  assert.equal(SYNTHETIC_ACCOUNT_DOCUMENT_NAME, 'dormduri-api-synthetic-account');
  assert.equal(
    synthetic.committed,
    buildSyntheticAccountDocument(readSyntheticAccountSources(repoRoot)),
  );
  assert.ok(Buffer.byteLength(synthetic.committed) <= DOCUMENT_SIZE_LIMIT);
  const { document } = synthetic;
  assert.equal(document.schemaVersion, '2.2');
  assert.deepEqual(Object.keys(document.parameters).sort(), [
    'action',
    'email',
    'passwordHash',
    'slot',
  ]);
  for (const parameter of Object.values(document.parameters)) {
    assert.equal(parameter.type, 'String');
    assert.equal(parameter.interpolationType, 'ENV_VAR');
    assert.equal(parameter.default, undefined);
  }
  assert.deepEqual(document.parameters.action.allowedValues, ['create', 'reset-password']);
  assert.deepEqual(SYNTHETIC_ACCOUNT_ACTIONS, ['create', 'reset-password']);
  assert.deepEqual(document.parameters.slot.allowedValues, [
    'web-smoke',
    'api-smoke',
    'cron',
    'owner-check',
    'none',
  ]);
  assert.deepEqual(document.parameters.slot.allowedValues, [...SYNTHETIC_ACCOUNT_SLOTS]);
  assert.equal(document.parameters.email.allowedPattern, SYNTHETIC_ACCOUNT_EMAIL_PATTERN);
  assert.equal(document.parameters.passwordHash.allowedPattern, SYNTHETIC_ACCOUNT_HASH_PATTERN);
  assert.equal(document.mainSteps.length, 1);
  assert.equal(document.mainSteps[0].action, 'aws:runShellScript');
  assert.deepEqual(document.mainSteps[0].precondition, { StringEquals: ['platformType', 'Linux'] });
  assert.ok(Number(document.mainSteps[0].inputs.timeoutSeconds) <= 600);
});

test('the synthetic account patterns admit only a random simulator label and a hash with the current Auth parameters', () => {
  const email = new RegExp(SYNTHETIC_ACCOUNT_EMAIL_PATTERN, 'u');
  const label = (length) => `success+${'a1-'.repeat(11).slice(0, length)}@simulator.amazonses.com`;
  for (const length of [20, 32]) assert.ok(email.test(label(length)), String(length));
  for (const rejected of [
    label(19),
    label(33),
    'success@simulator.amazonses.com',
    'success+abcdefghijklmnopqrstu@simulator.amazonses.com.evil',
    'bounce+abcdefghijklmnopqrstuvwxyz@simulator.amazonses.com',
    'success+ABCDEFGHIJKLMNOPQRSTUVWXYZ@simulator.amazonses.com',
    `${label(20)}\nx`,
  ]) {
    assert.equal(email.test(rejected), false, rejected);
  }
  const hash = new RegExp(SYNTHETIC_ACCOUNT_HASH_PATTERN, 'u');
  const encoded = (parameters, salt = 22, digest = 43) =>
    `$argon2id$v=19$${parameters}$${'s'.repeat(salt)}$${'h'.repeat(digest)}`;
  assert.ok(hash.test(encoded('m=19456,t=2,p=1')));
  for (const rejected of [
    encoded('m=65536,t=3,p=4'),
    encoded('m=19456,t=1,p=1'),
    encoded('m=19456,t=2,p=1', 21),
    encoded('m=19456,t=2,p=1', 22, 44),
    encoded('m=19456,t=2,p=1').replace('argon2id', 'argon2i'),
    `${encoded('m=19456,t=2,p=1')}\n`,
    'not-a-hash',
  ]) {
    assert.equal(hash.test(rejected), false, rejected);
  }
  // 같은 형식을 script도 다시 본다(document를 거치지 않은 실행에서도).
  const { script } = readSyntheticAccountSources(repoRoot);
  assert.ok(script.includes(`email_re='${SYNTHETIC_ACCOUNT_EMAIL_PATTERN}'`));
  assert.ok(script.includes(`hash_re='${SYNTHETIC_ACCOUNT_HASH_PATTERN}'`));
});

test('the synthetic account script runs only the profiled one-off of the current API record and never prints the address or hash', () => {
  const { body, lines } = synthetic;
  assert.ok(body.includes('document_name=dormduri-api-synthetic-account'));
  assert.match(body, /^document_source=[a-f0-9]{64}$/mu);
  // 배포 document와 같은 host lock이라 배포 중에는 돌지 않는다.
  assert.ok(body.includes('exec 9>"${state}/lock"'));
  assert.ok(firstLine(lines, /flock -n 9/u) < firstLine(lines, /docker compose/u));
  assert.ok(firstLine(lines, /use_api_record "\$\{api_state\}\/current"/u) > 0);
  const { script } = readSyntheticAccountSources(repoRoot);
  const compose = script
    .split('\n')
    .filter((line) => !/^\s*#/u.test(line) && /docker /u.test(line));
  assert.equal(compose.length, 1, compose.join('\n'));
  for (const option of [
    '-p "${project}"',
    '-f "${api_fragment}"',
    '--profile synthetic-account',
    'run --rm --no-deps --pull never -T',
  ]) {
    assert.ok(compose[0].includes(option), option);
  }
  // 주소와 hash는 one-off 인자로만 간다: 표준 출력·host log로 가는 say·echo·fail 줄에 없다.
  for (const line of lines.filter((text) => /\b(say|echo|printf|fail)\b/u.test(text))) {
    assert.equal(
      /\$\{?(email|password_hash|SSM_email|SSM_passwordHash)\b/u.test(line),
      false,
      line,
    );
  }
  assert.equal(/set -x|xtrace/u.test(body), false);
});

// 메일 발신 경로: rollout 전에 새 API image로 SES 설정을 확인하고, outbox 단계는 host ingress의
// Auth 응답으로 정한 단계와 닫힌 시각을 받는다. 둘 다 migrate 전이고 rollback은 돌지 않는다.
test('the API document checks the mail config with the new image and reads the Auth stage before migrate', () => {
  const deploy = caseBody(api.body, 'deploy');
  const preflight = deploy.indexOf('mail_preflight || abort mail-config');
  const stage = deploy.indexOf('auth_stage || abort auth-stage');
  const migrate = deploy.indexOf('run_migrate');
  assert.ok(
    preflight >= 0 && preflight < stage && stage < migrate,
    'mail config, then Auth stage, then migrate',
  );
  assert.doesNotMatch(caseBody(api.body, 'rollback'), /mail_preflight|auth_stage/u);
  const check = functionBody(api.body, 'mail_preflight');
  // The api service itself (its env, secret release and SES credential mount), not a copy of them.
  assert.match(
    check,
    /run_compose run --rm --no-deps --entrypoint \/app\/entrypoint\.sh api node \/app\/dist\/ses-preflight-cli\.js/u,
  );
  // SSM output gets only the MAIL_CONFIG lines (bounded fields); other CLI output stays in the host log.
  assert.match(check, /sed -n '\/\^MAIL_CONFIG \/p'/u);
  // The probe is the shared library function both documents call. It goes to the same host name the Web document's
  // smoke uses.
  const webHost = /^host=(\S+)$/mu.exec(web.body)?.[1];
  assert.ok(webHost);
  for (const { body } of [web, api]) {
    const probe = functionBody(body, 'auth_stage_now');
    assert.ok(probe.includes(`--resolve "${webHost}:443:127.0.0.1"`));
    assert.ok(probe.includes(`"https://${webHost}/api/auth/session/resolve"`));
    assert.match(probe, /grep -qF '"status":"coming-soon"'/u);
  }
  const auth = functionBody(api.body, 'auth_stage');
  assert.match(auth, /AUTH_MAIL_OUTBOX_STAGE=\$\(auth_stage_now\)/u);
  // The closing time is the Web document's transition record first, then the time the Web record changed.
  assert.match(auth, /\$\(auth_closed_time \|\| utc_mtime "\$\{web_record\}"\)/u);
  assert.match(api.body, /^utc_mtime\(\) \{ date -u -d "@\$\(stat -c %Y "\$1"\)"/mu);
  // The closed-stage body is the ingress api-coming-soon row.
  const responses = JSON.parse(
    readFileSync(resolve(repoRoot, 'infra/user-host/scripts/ingress-responses.json'), 'utf8'),
  );
  const row = responses.rows.find((item) => item.id === 'api-coming-soon');
  assert.equal(row.status, 503);
  assert.equal(row.body, '{"status":"coming-soon"}');
});

// SES 발신 credential 갱신 document: Owner만 보내고 파라미터가 없다. 갱신 script·unit을 쓰고 한 번 갱신한 뒤 timer를 켠다.
test('the SES credential document installs the refresh script and timer and is the generator output', () => {
  const committed = readFileSync(resolve(repoRoot, SES_CREDENTIALS_DOCUMENT_PATH), 'utf8');
  assert.equal(committed, buildSesCredentialsDocument(readSesCredentialsSources(repoRoot)));
  assert.equal(SES_CREDENTIALS_DOCUMENT_NAME, 'dormduri-api-ses-credentials');
  const document = JSON.parse(committed);
  assert.equal(document.parameters, undefined);
  const body = document.mainSteps[0].inputs.runCommand.join('\n');
  assert.match(body, /role=dormduri-api-ses-send$/mu);
  assert.match(body, /^dir=\/opt\/dormduri\/secrets\/api\/ses-credentials$/mu);
  assert.match(body, /--duration-seconds 3600/u);
  assert.match(body, /^OnUnitActiveSec=15min$/mu);
  const refresh = body.indexOf('if ! bash "${refresh}"');
  const timer = body.indexOf('systemctl enable --now "${unit}.timer"');
  assert.ok(refresh >= 0 && refresh < timer, 'refresh once before enabling the timer');
  // The credential file is replaced atomically in the mounted directory and never printed.
  assert.match(body, /mv -f "\$\{tmp\}" "\$\{dir\}\/credentials\.json"/u);
  assert.doesNotMatch(body, /echo .*\$\{account\}|printf .*\$\{account\}/u);
});

// host 도구 document: Owner만 보내고 파라미터가 없다. 배포 document와 같은 host lock 안에서 두 파일을 digest 확인 뒤 바꾼다.
test('the host tools document is the generator output, takes no parameters and replaces the tools under the host lock', () => {
  assert.equal(HOST_TOOLS_DOCUMENT_NAME, 'dormduri-api-host-tools');
  assert.equal(hostTools.committed, buildHostToolsDocument(readHostToolsSources(repoRoot)));
  assert.ok(Buffer.byteLength(hostTools.committed) <= DOCUMENT_SIZE_LIMIT);
  assert.equal(hostTools.document.parameters, undefined);
  const lock = hostTools.lines.indexOf('exec 9>"${state}/lock"');
  const write = firstLine(hostTools.lines, /secret_bundle\.py\.tmp" <</u);
  const check = firstLine(hostTools.lines, /^if ! sha256sum --check --status/u);
  const swap = firstLine(hostTools.lines, /^mv -f "\$\{tools\}\/secret_bundle\.py\.tmp"/u);
  assert.ok(lock >= 0 && lock < write && write < check && check < swap, 'lock, write, check, swap');
  assert.match(hostTools.body, /^umask 077$/mu);
});

// aws 오류 정리는 배포 document의 공통 library와 혼자 도는 SES 갱신 script에 같은 본문으로 있다.
test('the aws error filter has one body in the shared library and the SES refresh script', () => {
  const ses = load(SES_CREDENTIALS_DOCUMENT_PATH);
  const shared = functionBody(web.body, 'quiet_aws');
  for (const body of [api.body, ses.body]) assert.equal(functionBody(body, 'quiet_aws'), shared);
  // 모든 aws 호출은 그 함수를 거치거나(관측은 시간 상한 함수까지 함께) stderr를 host log로 바로 보내지 않는다.
  for (const { lines } of [web, api, ses])
    for (const line of lines.filter((text) =>
      /(?:^|[\s(])aws (?:sts|ecr|secretsmanager)\b/u.test(text),
    ))
      assert.match(line, /quiet_aws (?:obs_within \S+ )?aws /u, line);
});

// 부팅 갱신 unit은 Docker보다 먼저 돌고, 실패해도 Docker를 막지 않는다(Requires 없음, 시간 상한 있음).
test('the SES boot refresh runs before Docker with a time limit and without blocking it', () => {
  const { body } = load(SES_CREDENTIALS_DOCUMENT_PATH);
  const unit = /cat >"\$\{units\}\/\$\{unit\}-boot\.service" <<UNIT\n([\s\S]*?)\nUNIT/u.exec(
    body,
  )?.[1];
  assert.ok(unit);
  assert.match(unit, /^Before=docker\.service$/mu);
  assert.match(unit, /^TimeoutStartSec=120$/mu);
  assert.match(unit, /^WantedBy=multi-user\.target$/mu);
  assert.doesNotMatch(unit, /Require|docker\.service[\s\S]*docker\.service/u);
});

// The Web switch without a cut (ssm/rollout.sh). The harness runs every order and failure; these pin what only the text shows.
test('the Web switch checks the new Web before it gets requests and retires the old one after the requests it has', () => {
  const roll = functionBody(web.body, 'roll_web');
  const steps = [
    'pin-current pin_web "${old_web_name}"',
    'start start_web_beside',
    'direct-smoke direct_web_smoke',
    'switch switch_web "${new_web_name}"',
    'host-smoke web_host_smoke',
    'switch-back switch_web_back',
    'remove-new remove_web_except "${old_web_id}"',
  ].map((step) => roll.indexOf(`web_step ${step}`));
  assert.ok(steps[0] >= 0, 'the switch starts by pinning the running Web');
  assert.deepEqual(
    steps,
    [...steps].sort((a, b) => a - b),
  );
  assert.match(
    functionBody(web.body, 'start_web_beside'),
    /run_compose up -d --no-deps --no-recreate --scale web=2 --wait --wait-timeout 120 web \|\| return 1/u,
  );
  // The private listener accepts exactly the addresses the switch hands out (ingress-config.test.mjs).
  assert.ok(
    web.lines.includes(`web_addresses='${WEB_TRANSIT.web} ${WEB_TRANSIT.webBeside}'`),
    'web_addresses',
  );
  for (const name of ['deploy', 'rollback']) {
    const body = caseBody(web.body, name);
    const order = ['replace_web', 'record_put "${web_state}/current"', 'retire_old_web'].map(
      (call) => body.indexOf(call),
    );
    assert.ok(order[0] >= 0, name);
    assert.deepEqual(
      order,
      [...order].sort((a, b) => a - b),
      name,
    );
  }
  const retire = functionBody(web.body, 'retire_old_web');
  const wait = Number(/^\s*sleep (\d+)$/mu.exec(retire)?.[1]);
  // The Web gives up an API call after 8 seconds (BFF_DEFAULT_TIMEOUT_MS), and a page makes a few in a row.
  assert.ok(wait >= 30, `${wait}s`);
  assert.ok(retire.indexOf('sleep') < retire.indexOf('remove_web_except'));
});

// The stop-first order replaces an ingress of an earlier fragment too, whose own stop signal still waits for open sockets.
test('the stop-first order never waits for the sockets of the ingress it replaces', () => {
  const start = functionBody(web.body, 'start_record');
  assert.match(start, /run_compose up -d \$\(orphan_flag\) --force-recreate --timeout 1 /u);
  const order = ['drop_spare_web', 'write_web_route web', 'run_compose up'].map((part) =>
    start.indexOf(part),
  );
  assert.ok(order[0] >= 0 && order[0] < order[1] && order[1] < order[2]);
});
