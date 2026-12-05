import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'vitest';
import { fileURLToPath } from 'node:url';

import { scanText } from './public-record-scan.mjs';
import {
  attestationManifestDigest,
  gitDeployTag,
  hasSbomLayer,
  inMaintenance,
  LIST_PAGES,
  imageDeployTag,
  lastBuildDeployRecord,
  matchesRecord,
  parseStageRecord,
  planRun,
  readReleases,
  renderStageRecord,
  sameRunRecord,
  servingRecord,
  servingState,
  BACKOFFICE_SMOKE,
  STAGES,
  STAGE_WINDOW,
  stageReleases,
} from './release-record.mjs';

const repoRoot = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const digest = (character) => `sha256:${character.repeat(64)}`;
const commit = (character) => character.repeat(40);
const pair = (web, ingress) => ({ web: digest(web), ingress: digest(ingress) });
const runUrl = 'https://github.com/woohyun365/dormduri/actions/runs/41573137218';
const input = (overrides = {}) => ({
  action: 'deploy',
  releaseId: 'deploy-web-20261103-42',
  sourceCommit: commit('c'),
  pair: pair('a', 'b'),
  sbom: { web: digest('5'), ingress: digest('6') },
  executionPath: 'build',
  runUrl,
  smoke: 'external smoke (serving): 21/21 passed',
  previousSafe: pair('d', 'e'),
  operator: 'woohyun365',
  collectedAt: '2026-11-03T05:40:00Z',
  ...overrides,
});
let created = 0;
const release = (overrides = {}, tagCommit = commit('c')) => {
  created += 1;
  return {
    tagName: `deploy-web-20261103-${created}`,
    createdAt: `2026-11-03T0${Math.min(created, 9)}:00:00Z`,
    tagCommit,
    body: renderStageRecord(input(overrides)),
  };
};

test('deploy tags follow D-WB3·D-WB5 names in UTC and never form a 12-digit run', () => {
  const date = new Date('2026-10-27T15:30:59Z');
  assert.equal(imageDeployTag(date, 42), 'deploy-20261027T1530-42');
  assert.equal(gitDeployTag(date, 42), 'deploy-web-20261027-42');
  assert.equal(imageDeployTag(new Date('2026-01-02T03:04:00+09:00'), 7), 'deploy-20260101T1804-7');
  assert.doesNotMatch(imageDeployTag(date, 123456), /[0-9]{12}/u);
});

// 상위 배포 workflow(build 경로)의 run 번호와 CD dispatch의 run 번호는 따로 센다. 같은 날 같은 번호여도 tag가 다르고, 이미 다른
// 실행의 Release가 쓰는 tag면 record job이 멈춘다(저장소 구조 계획 S5b RED 5).
test('the build and dispatch entry points get different deploy tags and a tag taken by another run stops the record', () => {
  const date = new Date('2026-12-02T15:30:00Z');
  assert.equal(gitDeployTag(date, 7, 'api', 'build'), 'deploy-api-20261202-b7');
  assert.equal(gitDeployTag(date, 7, 'api', 'dispatch'), 'deploy-api-20261202-7');
  assert.notEqual(imageDeployTag(date, 7, 'build'), imageDeployTag(date, 7, 'dispatch'));
  assert.equal(imageDeployTag(date, 7, 'build'), 'deploy-20261202T1530-b7');
  assert.throws(() => gitDeployTag(date, 7, 'api', 'push'), /unknown execution path/u);
  for (const tag of ['deploy-api-20261202-b7', 'deploy-api-20261202-7', 'deploy-api-20261111-42'])
    assert.match(tag, STAGES.api.gitTag, tag);
  assert.doesNotMatch('deploy-api-20261202-x7', STAGES.api.gitTag);
  const body = renderStageRecord(input());
  assert.equal(sameRunRecord(body, runUrl), true, 'a re-run keeps the Release of its run');
  assert.equal(
    sameRunRecord(body, 'https://github.com/woohyun365/dormduri/actions/runs/41573137219'),
    false,
    'another run with the same tag stops',
  );
  assert.equal(sameRunRecord('', runUrl), false);
});

// build 경로 기록은 runtime manifest와 실행 경로를 적고, 줄이 없는 옛 기록은 provenance 문장으로 실행 경로를 읽는다. 배포 계획은
// 지금 serving 기록을, schema gate는 마지막 build 경로 deploy 기록을 기준으로 삼는다.
test('the stage record carries the execution path and runtime manifests and old records read their path', () => {
  const built = renderStageRecord(input({ runtimeManifest: { web: digest('7') } }));
  assert.match(built, /^execution_path: build$/mu);
  assert.match(built, new RegExp(`^runtime_manifest:\n {2}- dormduri/web: ${digest('7')}$`, 'mu'));
  assert.deepEqual(parseStageRecord(built).runtimeManifest, { web: digest('7') });
  const dispatched = renderStageRecord(input({ executionPath: 'dispatch', action: 'rollback' }));
  assert.match(dispatched, /^runtime_manifest: 없음\(dispatch는 build하지 않음\)$/mu);
  assert.match(dispatched, /provenance 검증·배포 기록 대조 통과/u);
  const old = (body) =>
    body.replace(/^execution_path: .+\n/mu, '').replace(/^runtime_manifest: .+\n/mu, '');
  assert.equal(parseStageRecord(old(renderStageRecord(input()))).executionPath, 'build');
  assert.equal(parseStageRecord(old(dispatched)).executionPath, 'dispatch');
  const at = (hour, overrides, tag) => ({
    tagName: tag,
    createdAt: `2026-12-02T0${hour}:00:00Z`,
    body: renderStageRecord(input({ releaseId: tag, ...overrides })),
  });
  const releases = [
    at(
      1,
      { sourceCommit: commit('1'), runtimeManifest: { web: digest('1') } },
      'deploy-web-20261202-b1',
    ),
    at(2, { sourceCommit: commit('2'), executionPath: 'dispatch' }, 'deploy-web-20261202-5'),
    at(
      3,
      { sourceCommit: commit('3'), action: 'maintenance', executionPath: 'dispatch' },
      'deploy-web-20261202-6',
    ),
  ];
  assert.equal(
    servingRecord(releases).sourceCommit,
    commit('2'),
    'maintenance keeps the serving bundle',
  );
  assert.equal(lastBuildDeployRecord(releases).sourceCommit, commit('1'));
  assert.deepEqual(lastBuildDeployRecord(releases).runtimeManifest, { web: digest('1') });
  assert.equal(servingRecord([]), null);
  assert.equal(lastBuildDeployRecord(releases.slice(1)), null);
});

test('the stage record has the template fields in order and passes the public record scan', () => {
  const evidence = readFileSync(
    resolve(repoRoot, 'infra/runbooks/release/production-release-evidence.md'),
    'utf8',
  );
  const template = /## 단계 배포 기록[\s\S]*?```yaml\n([\s\S]*?)```/u.exec(evidence)[1];
  const fields = (yaml) => yaml.match(/^[a-z_]+(?=:)/gmu);
  const body = renderStageRecord(input());
  const yaml = /```yaml\n([\s\S]*?)```/u.exec(body)[1];
  assert.deepEqual(fields(yaml), fields(template));
  for (const line of [
    'stage: web',
    'aggregate_state: COLLECTING',
    'final_decision: PENDING_TARGET',
    'redaction_confirmed: true',
    `  - dormduri/web@${digest('a')}`,
    `  - dormduri/ingress@${digest('b')}`,
    `  - run: ${runUrl}`,
  ]) {
    assert.ok(yaml.split('\n').includes(line), line);
  }
  assert.doesNotMatch(yaml, /: PASS\b/u, 'the record job never judges a component');
  assert.match(yaml, /SBOM attestation manifest sha256:5{64}/u);
  assert.deepEqual(scanText(body), []);
});

test('the stage record refuses values outside the fixed forms', () => {
  for (const overrides of [
    { action: 'restart' },
    { releaseId: 'v1.0.0' },
    { sourceCommit: 'main' },
    { pair: { web: 'dormduri/web:latest', ingress: digest('b') } },
    { sbom: { web: digest('5') } },
    { executionPath: 'schedule' },
    { runtimeManifest: { api: digest('7') } },
    { runtimeManifest: { web: 'sha256:short' } },
    { runUrl: 'https://example.org/run/1' },
    { smoke: 'external smoke (serving): 21/21 passed\nrelease_commit_sha: x' },
    { operator: 'owner@example.org' },
    { collectedAt: 'yesterday' },
    { previousSafe: { web: digest('d') } },
  ]) {
    assert.throws(() => renderStageRecord(input(overrides)), JSON.stringify(overrides));
  }
});

test('the stage record parses back to its action, source, pair and previous safe pair', () => {
  assert.deepEqual(parseStageRecord(renderStageRecord(input())), {
    action: 'deploy',
    sourceCommit: commit('c'),
    pair: pair('a', 'b'),
    previousSafe: pair('d', 'e'),
    executionPath: 'build',
    runtimeManifest: {},
  });
  assert.equal(
    parseStageRecord(renderStageRecord(input({ previousSafe: null }))).previousSafe,
    null,
  );
  assert.match(renderStageRecord(input({ previousSafe: null })), /previous_safe: 없음\(첫 배포\)/u);
  assert.equal(parseStageRecord('action: deploy\n'), null);
});

test('serving state follows the host rules for deploy, redeploy, rollback and maintenance', () => {
  const first = release({ previousSafe: null });
  assert.deepEqual(servingState([]), { current: null, previousSafe: null });
  assert.deepEqual(planRun({ action: 'deploy', pair: pair('a', 'b') }, []), {
    previousSafe: null,
    rollbackTarget: null,
  });
  // A new pair after the first deploy keeps the first pair as the rollback target.
  assert.deepEqual(
    planRun({ action: 'deploy', pair: pair('f', 'b') }, [first]).rollbackTarget,
    pair('a', 'b'),
  );
  // A redeploy of the serving pair keeps the host previous pair unchanged.
  const second = release({ pair: pair('f', 'b'), previousSafe: pair('a', 'b') });
  assert.deepEqual(
    planRun({ action: 'deploy', pair: pair('f', 'b') }, [first, second]).rollbackTarget,
    pair('a', 'b'),
  );
  // A rollback must name the previous safe pair and clears it.
  assert.throws(() => planRun({ action: 'rollback', pair: pair('9', '9') }, [first, second]));
  assert.deepEqual(planRun({ action: 'rollback', pair: pair('a', 'b') }, [first, second]), {
    previousSafe: null,
    rollbackTarget: null,
  });
  // A maintenance record changes neither the serving pair nor the previous safe pair.
  const rolledBack = release({ action: 'rollback', previousSafe: null });
  const maintenance = release({ action: 'maintenance', pair: pair('7', '7'), previousSafe: null });
  assert.deepEqual(servingState([first, second, rolledBack, maintenance]), {
    current: pair('a', 'b'),
    previousSafe: null,
  });
  assert.equal(
    planRun({ action: 'deploy', pair: pair('a', 'b') }, [first, second, rolledBack]).rollbackTarget,
    null,
  );
  // Releases outside the deploy tag pattern are not records.
  assert.deepEqual(servingState([{ ...first, tagName: 'v1.0.0' }]).current, null);
});

test('a dispatch pair matches only a record whose tag points at the attested source commit', () => {
  const recorded = release();
  const dispatch = { sourceCommit: commit('c'), web: digest('a'), ingress: digest('b') };
  assert.equal(matchesRecord([recorded], dispatch), true);
  assert.equal(matchesRecord([recorded], { ...dispatch, web: digest('9') }), false);
  assert.equal(matchesRecord([recorded], { ...dispatch, sourceCommit: commit('d') }), false);
  assert.equal(matchesRecord([{ ...recorded, tagCommit: commit('d') }], dispatch), false);
  assert.equal(matchesRecord([{ ...recorded, tagName: 'release-1' }], dispatch), false);
});

test('a dispatch record tagged at its run commit feeds the serving state and vouches only when tag and source match', () => {
  // The record job tags the run commit. A dispatch run's commit is the main head it ran from, so a
  // later dispatch of the pair matches its push record, or a dispatch record whose run commit was the source.
  const sourceA = commit('c');
  const sourceB = commit('f');
  const runCommit = commit('9');
  const at = (hour) => `2026-11-04T${hour}:00:00Z`;
  const pushA = { ...release({ previousSafe: null }, sourceA), createdAt: at('10') };
  const pushB = {
    ...release(
      { sourceCommit: sourceB, pair: pair('f', '1'), previousSafe: pair('a', 'b') },
      sourceB,
    ),
    createdAt: at('11'),
  };
  const rollbackA = {
    ...release({ action: 'rollback', executionPath: 'dispatch', previousSafe: null }, runCommit),
    createdAt: at('12'),
  };
  const releases = [pushA, pushB, rollbackA];
  const dispatchA = { sourceCommit: sourceA, web: digest('a'), ingress: digest('b') };
  assert.deepEqual(servingState(releases), { current: pair('a', 'b'), previousSafe: null });
  assert.equal(matchesRecord(releases, dispatchA), true);
  assert.equal(matchesRecord([rollbackA], dispatchA), false);
  // A dispatch record tagged at the run commit R never vouches for its pair at R itself.
  assert.equal(matchesRecord([rollbackA], { ...dispatchA, sourceCommit: runCommit }), false);
  // A dispatch run from the source commit itself tags that commit and matches like a push record.
  assert.equal(matchesRecord([{ ...rollbackA, tagCommit: sourceA }], dispatchA), true);
  assert.deepEqual(planRun({ action: 'deploy', pair: pair('f', '1') }, releases), {
    previousSafe: pair('a', 'b'),
    rollbackTarget: pair('a', 'b'),
  });
});

test('the SBOM check reads the BuildKit index and attestation manifest shapes', () => {
  const image = { mediaType: 'application/vnd.oci.image.manifest.v1+json', digest: digest('1') };
  const attestation = {
    mediaType: 'application/vnd.oci.image.manifest.v1+json',
    digest: digest('2'),
    annotations: {
      'vnd.docker.reference.digest': digest('1'),
      'vnd.docker.reference.type': 'attestation-manifest',
    },
  };
  assert.equal(attestationManifestDigest({ manifests: [image, attestation] }), digest('2'));
  assert.throws(() => attestationManifestDigest({ manifests: [image] }));
  assert.throws(() =>
    attestationManifestDigest({
      manifests: [image, { ...image, digest: digest('3') }, attestation],
    }),
  );
  assert.throws(() =>
    attestationManifestDigest({
      manifests: [
        image,
        {
          ...attestation,
          annotations: { ...attestation.annotations, 'vnd.docker.reference.digest': digest('3') },
        },
      ],
    }),
  );
  const layer = {
    mediaType: 'application/vnd.in-toto+json',
    annotations: { 'in-toto.io/predicate-type': 'https://spdx.dev/Document' },
  };
  assert.equal(hasSbomLayer({ layers: [layer] }), true);
  assert.equal(
    hasSbomLayer({
      layers: [
        {
          ...layer,
          annotations: { 'in-toto.io/predicate-type': 'https://slsa.dev/provenance/v1' },
        },
      ],
    }),
    false,
  );
});

// API 단계(production-api-baseline D-AB12·D-AB14·D-AB17). 같은 helper가 `--stage=api`로 API 묶음(api·api-migrate·
// observability-config)의 기록을 쓰고 읽는다. 두 단계의 Release는 tag 이름으로 갈려 서로의 지금 쌍·직전 쌍 계산에 들지 않는다.
// 관측 설정 digest는 묶음마다 같은 값(9)으로 두고, 그 digest만 다른 묶음은 따로 본다.
const apiPair = (api, migrate, observability = '9') => ({
  api: digest(api),
  'api-migrate': digest(migrate),
  'observability-config': digest(observability),
});
const apiInput = (overrides = {}) =>
  input({
    stage: 'api',
    releaseId: 'deploy-api-20261111-7',
    pair: apiPair('a', 'b'),
    sbom: { api: digest('5'), 'api-migrate': digest('6'), 'observability-config': digest('7') },
    previousSafe: apiPair('d', 'e'),
    ...overrides,
  });
let apiCreated = 0;
const apiRelease = (overrides = {}, tagCommit = commit('c')) => {
  apiCreated += 1;
  return {
    tagName: `deploy-api-20261111-${apiCreated}`,
    createdAt: `2026-11-11T0${Math.min(apiCreated, 9)}:30:00Z`,
    tagCommit,
    body: renderStageRecord(apiInput(overrides)),
  };
};
const yamlOf = (body) => /```yaml\n([\s\S]*?)```/u.exec(body)[1];

// 가장 최근 기록이 maintenance면 서비스가 내려가 있다(배포 계획이 건너뛰지 않는 조건). serving 기록은 그 앞 deploy 그대로다.
test('a stage is in maintenance only while its latest record is maintenance', () => {
  const deployed = apiRelease({ action: 'deploy' });
  const down = apiRelease({ action: 'maintenance' });
  assert.equal(inMaintenance([deployed, down], 'api'), true);
  assert.equal(servingRecord([deployed, down], 'api')?.action, 'deploy');
  assert.equal(inMaintenance([deployed, down, apiRelease({ action: 'rollback' })], 'api'), false);
  assert.equal(inMaintenance([deployed], 'api'), false);
  assert.equal(inMaintenance([], 'api'), false);
});

test('the API stage record keeps the template fields, names the API pair and passes the public record scan', () => {
  const evidence = readFileSync(
    resolve(repoRoot, 'infra/runbooks/release/production-release-evidence.md'),
    'utf8',
  );
  const template = /## 단계 배포 기록[\s\S]*?```yaml\n([\s\S]*?)```/u.exec(evidence)[1];
  const fields = (yaml) => yaml.match(/^[a-z_]+(?=:)/gmu);
  for (const action of ['deploy', 'rollback', 'maintenance']) {
    const body = renderStageRecord(apiInput({ action }));
    const yaml = yamlOf(body);
    assert.deepEqual(fields(yaml), fields(template), action);
    for (const line of [
      'stage: api',
      `release_id: deploy-api-20261111-7`,
      `  - dormduri/api@${digest('a')}`,
      `  - dormduri/api-migrate@${digest('b')}`,
      `  - dormduri/observability-config@${digest('9')}`,
      `  - run: ${runUrl}`,
      'aggregate_state: COLLECTING',
      'final_decision: PENDING_TARGET',
    ]) {
      assert.ok(yaml.split('\n').includes(line), `${action}: ${line}`);
    }
    assert.match(yaml, /signer \.github\/workflows\/api-cd\.yml, refs\/heads\/main/u);
    // host 안 smoke는 deploy·rollback만 돈다. maintenance는 API를 내리기만 해 그 통과를 적지 않는다.
    const smoke = yaml.split('\n').find((line) => line.startsWith('smoke: '));
    if (action === 'maintenance') {
      assert.match(smoke, /host 안 smoke 해당 없음\(API를 내림/u, action);
      assert.doesNotMatch(smoke, /readiness|metrics 닫힘|smoke 통과/u, action);
    } else {
      assert.match(
        smoke,
        /host 내부 smoke 통과\(SSM command Success: readiness, private listener 공개 열람 응답, metrics 닫힘\)/u,
        action,
      );
    }
    assert.doesNotMatch(yaml, /web-cd\.yml|dormduri\/(?:web|ingress)@/u, action);
    assert.doesNotMatch(yaml, /: PASS\b/u, 'the record job never judges a component');
    assert.match(body, /^API 단계 배포 기록\. 형식: /u);
    assert.deepEqual(scanText(body), [], action);
  }
});

test('API deploy records leave the DB components to the operator and other runs mark them unchanged (D-AB17)', () => {
  const components = (body) => {
    const yaml = yamlOf(body);
    return yaml
      .slice(yaml.indexOf('components:\n'), yaml.indexOf('\nsmoke: '))
      .split('\n')
      .slice(1);
  };
  const deploy = components(renderStageRecord(apiInput()));
  for (const name of [
    'Infrastructure target(API 부분)',
    'API Secrets Manager',
    'Lightsail runtime(API 묶음)',
    'Rollback',
    'DB migration·role grant·role smoke',
    'DB credential',
    'DB backup/restore',
  ]) {
    assert.ok(
      deploy.some((line) => line.startsWith(`  - ${name}: 미판정`)),
      `deploy: ${name} starts unjudged`,
    );
  }
  assert.ok(
    deploy.some((line) => /DB migration·role grant·role smoke: .*migrateStarted/u.test(line)),
    'the operator copies the migrate start time (UTC) from the host RESULT line',
  );
  for (const action of ['rollback', 'maintenance']) {
    const lines = components(renderStageRecord(apiInput({ action })));
    const db = lines.filter((line) => /\bDB\b/u.test(line));
    assert.deepEqual(
      db,
      [
        '  - DB migration·role grant·DB credential·backup/restore: 해당 없음(이 실행은 DB를 바꾸지 않음)',
      ],
      action,
    );
  }
  // 관측 component: deploy·rollback은 operator가 host RESULT 줄의 observability 값으로 판정하고, maintenance는 관측을 바꾸지 않는다.
  for (const action of ['deploy', 'rollback']) {
    const line = components(renderStageRecord(apiInput({ action }))).find((item) =>
      item.startsWith('  - 관측 stack'),
    );
    assert.match(
      line,
      /^ {2}- 관측 stack\(Prometheus·Loki·Alloy·Alertmanager·Grafana\)·Slack 경보·host 지표: 미판정\(/u,
    );
    assert.match(line, /observability 값/u, action);
  }
  assert.ok(
    components(renderStageRecord(apiInput({ action: 'maintenance' }))).includes(
      '  - 관측 stack: 해당 없음(이 실행은 관측을 바꾸지 않음)',
    ),
  );
  // A Web deploy never changes the DB, also after the API stage brought it in.
  const web = components(renderStageRecord(input()));
  assert.deepEqual(
    web.filter((line) => /\bDB\b/u.test(line)),
    [
      '  - DB·migration·role grant·DB credential·backup/restore: 해당 없음(이 실행은 DB를 바꾸지 않음)',
    ],
  );
});

test('the API stage refuses the Web release ID, image names and SBOM keys', () => {
  for (const [overrides, reason] of [
    [{ releaseId: 'deploy-web-20261111-7' }, /release ID is not a deploy-api tag/u],
    [{ pair: pair('a', 'b') }, /image pair is not api and api-migrate and observability-config/u],
    [
      { pair: { api: digest('a') } },
      /image pair is not api and api-migrate and observability-config/u,
    ],
    [
      { pair: { api: digest('a'), 'api-migrate': digest('b') } },
      /image pair is not api and api-migrate and observability-config/u,
    ],
    [
      { sbom: { api: digest('5'), 'api-migrate': digest('6') } },
      /SBOM manifest digest is missing/u,
    ],
    [{ sbom: { web: digest('5'), ingress: digest('6') } }, /SBOM manifest digest is missing/u],
    [{ previousSafe: pair('d', 'e') }, /previous safe pair is malformed/u],
    [{ stage: 'admin' }, /unknown stage: admin/u],
  ]) {
    assert.throws(() => renderStageRecord(apiInput(overrides)), reason, JSON.stringify(overrides));
  }
  assert.throws(
    () => renderStageRecord(input({ releaseId: 'deploy-api-20261103-42' })),
    /release ID is not a deploy-web tag/u,
  );
});

// 두 단계의 Release가 저장소 목록 하나에 섞인다. 한 단계의 창(최근 STAGE_WINDOW개)은 그 단계 tag만 세므로 다른 단계 Release가
// 많이 쌓여도 지금 묶음·직전 묶음과 dispatch 대조 기록을 잃지 않는다.
test('a stage keeps its own recent Releases however many the other stage adds', () => {
  const tag = (stage, n) => ({ tagName: `deploy-${stage}-20261111-${n}`, createdAt: '' });
  const newestFirst = [
    ...Array.from({ length: 150 }, (_, n) => tag('web', 300 - n)),
    tag('api', 2),
    tag('api', 1),
    ...Array.from({ length: STAGE_WINDOW + 5 }, (_, n) => tag('web', 100 - n)),
  ];
  assert.deepEqual(
    stageReleases(newestFirst, 'api').map((release) => release.tagName),
    ['deploy-api-20261111-2', 'deploy-api-20261111-1'],
  );
  const web = stageReleases(newestFirst, 'web');
  assert.equal(web.length, STAGE_WINDOW);
  assert.equal(web[0].tagName, 'deploy-web-20261111-300');
  assert.ok(web.every((release) => release.tagName.startsWith('deploy-web-')));
  assert.throws(() => stageReleases(newestFirst, 'admin'), /unknown stage: admin/u);
});

// 상위 배포 workflow 한 run은 Release를 열 번 가까이 읽는다(계획 셋, 배포 판정 셋, schema gate, 배포 job 셋). 한 번 읽기가 Release
// 수만큼 REST를 부르면 GITHUB_TOKEN 한도(저장소당 시간 1,000건)에 닿으므로 본문은 쪽마다 100개인 목록과 함께 받고 쪽 수는
// LIST_PAGES까지다. 목록의 created_at은 tag commit 시각이라 같은 commit의 Release끼리 같고, 그때는 만든 순서(id)가 새 것이다.
test('reading a stage takes the Release bodies from the paginated list instead of one call per Release', () => {
  const dir = mkdtempSync(join(tmpdir(), 'release-record-gh-'));
  const saved = {
    PATH: process.env.PATH,
    GITHUB_REPOSITORY: process.env.GITHUB_REPOSITORY,
    FAKE_GH_CALLS: process.env.FAKE_GH_CALLS,
    FAKE_GH_PAGES: process.env.FAKE_GH_PAGES,
  };
  try {
    const all = Array.from({ length: 120 }, (_, index) => {
      const n = index + 1;
      const at = Math.min(n, 119);
      const clock = [Math.floor(at / 60), at % 60].map((part) => String(part).padStart(2, '0'));
      return {
        id: 5000 + n,
        tag_name: `deploy-api-20261203-b${n}`,
        created_at: `2026-12-03T${clock.join(':')}:00Z`,
        body: `body ${n}`,
      };
    });
    // REST 쪽은 created_at 순서를 지키지 않는다. 마지막 둘(id 5119·5120)은 같은 commit 시각이다.
    const pages = [all.slice(0, 100).reverse(), all.slice(100)];
    writeFileSync(join(dir, 'pages.json'), JSON.stringify(pages));
    writeFileSync(
      join(dir, 'gh'),
      `#!/usr/bin/env node
const { appendFileSync, readFileSync } = require('node:fs');
const args = process.argv.slice(2);
appendFileSync(process.env.FAKE_GH_CALLS, JSON.stringify(args) + '\\n');
const pages = JSON.parse(readFileSync(process.env.FAKE_GH_PAGES, 'utf8'));
const all = pages.flat();
const page = /[?&]page=(\\d+)/u.exec(args[1] ?? '');
if (args[0] === 'api' && page) process.stdout.write(JSON.stringify(pages[Number(page[1]) - 1] ?? []));
else if (args[0] === 'release' && args[1] === 'list')
  process.stdout.write(JSON.stringify(all.map((r) => ({ tagName: r.tag_name, createdAt: r.created_at }))));
else if (args[0] === 'release' && args[1] === 'view')
  process.stdout.write(JSON.stringify({ body: all.find((r) => r.tag_name === args[2]).body }));
else process.exit(3);
`,
    );
    chmodSync(join(dir, 'gh'), 0o755);
    Object.assign(process.env, {
      PATH: `${dir}:${saved.PATH}`,
      GITHUB_REPOSITORY: 'example/repository',
      FAKE_GH_CALLS: join(dir, 'calls.log'),
      FAKE_GH_PAGES: join(dir, 'pages.json'),
    });
    const releases = readReleases({ stage: 'api' });
    const calls = () => readFileSync(join(dir, 'calls.log'), 'utf8').trim().split('\n');
    assert.equal(calls().length, 2, `gh calls: ${calls().length}`);
    assert.equal(releases.length, STAGE_WINDOW);
    assert.deepEqual(
      releases.slice(0, 3).map(({ tagName, body }) => [tagName, body]),
      [
        ['deploy-api-20261203-b120', 'body 120'],
        ['deploy-api-20261203-b119', 'body 119'],
        ['deploy-api-20261203-b118', 'body 118'],
      ],
    );
    assert.equal(releases.at(-1).tagName, 'deploy-api-20261203-b21');
    // 쪽이 LIST_PAGES보다 많아도 그만큼만 읽는다(호출 상한).
    const many = Array.from({ length: (LIST_PAGES + 2) * 100 }, (_, index) => ({
      id: 9000 + index,
      tag_name: `deploy-web-20261203-b${index + 1}`,
      created_at: '2026-12-03T00:00:00Z',
      body: '',
    }));
    writeFileSync(
      join(dir, 'pages.json'),
      JSON.stringify(
        Array.from({ length: LIST_PAGES + 2 }, (_, n) => many.slice(n * 100, n * 100 + 100)),
      ),
    );
    writeFileSync(join(dir, 'calls.log'), '');
    readReleases({ stage: 'web' });
    assert.equal(calls().length, LIST_PAGES);
  } finally {
    for (const [name, value] of Object.entries(saved))
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('each stage parses and plans only its own Releases', () => {
  const apiFirst = apiRelease({ previousSafe: null });
  const webFirst = release({ previousSafe: null });
  const apiBody = apiFirst.body;
  assert.deepEqual(parseStageRecord(apiBody, 'api'), {
    action: 'deploy',
    sourceCommit: commit('c'),
    pair: apiPair('a', 'b'),
    previousSafe: null,
    executionPath: 'build',
    runtimeManifest: {},
  });
  assert.equal(parseStageRecord(apiBody, 'web'), null);
  assert.equal(parseStageRecord(apiBody), null, 'the default stage is web');
  assert.equal(parseStageRecord(webFirst.body, 'api'), null);
  const mixed = [webFirst, apiFirst];
  assert.deepEqual(servingState(mixed, 'api'), { current: apiPair('a', 'b'), previousSafe: null });
  assert.deepEqual(servingState(mixed, 'web'), { current: pair('a', 'b'), previousSafe: null });
  assert.deepEqual(
    planRun({ action: 'deploy', pair: apiPair('f', 'b') }, mixed, 'api').rollbackTarget,
    apiPair('a', 'b'),
  );
  assert.throws(() => planRun({ action: 'deploy', pair: pair('f', 'b') }, mixed, 'api'));
  // 관측 설정 digest만 바뀐 배포도 다른 묶음이라 host current가 직전 안전 묶음이 된다(rollback이 그 설정으로 되돌린다).
  assert.deepEqual(
    planRun({ action: 'deploy', pair: apiPair('a', 'b', '8') }, mixed, 'api').rollbackTarget,
    apiPair('a', 'b'),
  );
  const second = apiRelease({ pair: apiPair('f', 'b'), previousSafe: apiPair('a', 'b') });
  assert.deepEqual(
    planRun({ action: 'rollback', pair: apiPair('a', 'b') }, [...mixed, second], 'api'),
    {
      previousSafe: null,
      rollbackTarget: null,
    },
  );
  // A Web Release with the same tag time never vouches for an API dispatch, and the other way round.
  const dispatch = { sourceCommit: commit('c'), pair: apiPair('a', 'b') };
  assert.equal(matchesRecord(mixed, dispatch, 'api'), true);
  assert.equal(matchesRecord([webFirst], dispatch, 'api'), false);
  assert.equal(
    matchesRecord([apiFirst], {
      sourceCommit: commit('c'),
      web: digest('a'),
      ingress: digest('b'),
    }),
    false,
  );
  assert.equal(gitDeployTag(new Date('2026-11-11T15:30:00Z'), 7, 'api'), 'deploy-api-20261111-7');
  assert.throws(() => gitDeployTag(new Date('2026-11-11T15:30:00Z'), 7, 'admin'));
});

// 백오피스 단계(backoffice-foundation D-BF16). 묶음은 backoffice-api·backoffice-web·backoffice-ingress와 관측 설정
// image(관측 설정 image 칸이 생긴 기록부터)이고, 공개 주소가 없어 smoke 칸은 host 안 smoke를 담은 SSM command 결과 한 줄이다. migration은
// api-cd가 먼저 적용하므로 DB migration은 해당 없음이다.
const boPair = (api, web, ingress, obs = '9') => ({
  'backoffice-api': digest(api),
  'backoffice-web': digest(web),
  'backoffice-ingress': digest(ingress),
  'backoffice-observability-config': digest(obs),
});
// 옛 기록: 관측 설정 줄(images·attestation·previous_safe)이 없는 본문.
const legacyBody = (body) =>
  body
    .split('\n')
    .filter((line) => !line.includes('backoffice-observability-config'))
    .join('\n');
const legacyPair = (api, web, ingress) => {
  const { 'backoffice-observability-config': _obs, ...rest } = boPair(api, web, ingress);
  return rest;
};
const boInput = (overrides = {}) =>
  input({
    stage: 'backoffice',
    releaseId: 'deploy-backoffice-20261122-3',
    pair: boPair('a', 'b', 'c'),
    sbom: {
      'backoffice-api': digest('5'),
      'backoffice-web': digest('6'),
      'backoffice-ingress': digest('7'),
      'backoffice-observability-config': digest('8'),
    },
    smoke: BACKOFFICE_SMOKE,
    previousSafe: boPair('d', 'e', 'f'),
    ...overrides,
  });

test('the backoffice stage record keeps the template fields, names its bundle and passes the public record scan', () => {
  const evidence = readFileSync(
    resolve(repoRoot, 'infra/runbooks/release/production-release-evidence.md'),
    'utf8',
  );
  const template = /## 단계 배포 기록[\s\S]*?```yaml\n([\s\S]*?)```/u.exec(evidence)[1];
  const fields = (yaml) => yaml.match(/^[a-z_]+(?=:)/gmu);
  for (const action of ['deploy', 'rollback', 'maintenance']) {
    const body = renderStageRecord(boInput({ action }));
    const yaml = yamlOf(body);
    assert.deepEqual(fields(yaml), fields(template), action);
    for (const line of [
      'stage: backoffice',
      'release_id: deploy-backoffice-20261122-3',
      `  - dormduri/backoffice-api@${digest('a')}`,
      `  - dormduri/backoffice-web@${digest('b')}`,
      `  - dormduri/backoffice-ingress@${digest('c')}`,
      `  - dormduri/backoffice-observability-config@${digest('9')}`,
      '  - DB migration·role grant: 해당 없음(백오피스 묶음은 migration을 실행하지 않음, api-cd가 먼저 적용)',
    ]) {
      assert.ok(yaml.split('\n').includes(line), `${action}: ${line}`);
    }
    assert.match(yaml, /signer \.github\/workflows\/backoffice-cd\.yml, refs\/heads\/main/u);
    const smoke = yaml.split('\n').find((line) => line.startsWith('smoke: '));
    assert.ok(smoke.startsWith(`smoke: ${BACKOFFICE_SMOKE}, `), action);
    if (action === 'maintenance') assert.match(smoke, /host 안 smoke 해당 없음/u);
    else
      assert.match(
        smoke,
        /다른 Host 421·다른 Origin 403·metric token·publish 127\.0\.0\.1:4300 하나/u,
      );
    assert.doesNotMatch(
      yaml,
      /external smoke|api-cd\.yml|web-cd\.yml|dormduri\/(?:api|web|ingress)@/u,
      action,
    );
    assert.doesNotMatch(yaml, /: PASS\b/u);
    assert.match(body, /^백오피스 단계 배포 기록\. 형식: /u);
    assert.deepEqual(scanText(body), [], action);
  }
});

test('the backoffice stage refuses an external smoke summary and the other stage bundles', () => {
  for (const [overrides, reason] of [
    [
      { smoke: 'external smoke (serving): 21/21 passed' },
      /smoke is not "host smoke \(backoffice\)/u,
    ],
    [{ smoke: `${BACKOFFICE_SMOKE} ` }, /smoke is not/u],
    [{ releaseId: 'deploy-api-20261122-3' }, /release ID is not a deploy-backoffice tag/u],
    [
      { pair: apiPair('a', 'b') },
      /image pair is not backoffice-api and backoffice-web and backoffice-ingress and backoffice-observability-config/u,
    ],
    [{ previousSafe: pair('d', 'e') }, /previous safe pair is malformed/u],
    // 새 기록의 묶음은 관측 설정까지 넷이다(옛 기록 칸 없음은 previous_safe만 받는다).
    [
      { pair: legacyPair('a', 'b', 'c') },
      /image pair is not backoffice-api and backoffice-web and backoffice-ingress and backoffice-observability-config/u,
    ],
  ]) {
    assert.throws(() => renderStageRecord(boInput(overrides)), reason, JSON.stringify(overrides));
  }
  assert.throws(
    () => renderStageRecord(input({ smoke: BACKOFFICE_SMOKE })),
    /external smoke summary/u,
  );
});

test('the backoffice stage plans from its own Releases with the host deploy and rollback rules', () => {
  let n = 0;
  const boRelease = (overrides) => {
    n += 1;
    return {
      tagName: `deploy-backoffice-20261122-${n}`,
      createdAt: `2026-11-22T0${n}:00:00Z`,
      tagCommit: commit('c'),
      body: renderStageRecord(boInput(overrides)),
    };
  };
  const first = boRelease({ previousSafe: null });
  const mixed = [release({ previousSafe: null }), apiRelease({ previousSafe: null }), first];
  assert.deepEqual(servingState(mixed, 'backoffice'), {
    current: boPair('a', 'b', 'c'),
    previousSafe: null,
  });
  // 셋 가운데 하나만 바뀌어도 다른 묶음이라 지금 묶음이 직전 안전 묶음이 된다(host deploy.sh와 같음).
  assert.deepEqual(
    planRun({ action: 'deploy', pair: boPair('a', 'b', '8') }, mixed, 'backoffice').rollbackTarget,
    boPair('a', 'b', 'c'),
  );
  assert.equal(
    planRun({ action: 'deploy', pair: boPair('a', 'b', 'c') }, mixed, 'backoffice').previousSafe,
    null,
  );
  const second = boRelease({ pair: boPair('1', '2', '3'), previousSafe: boPair('a', 'b', 'c') });
  assert.throws(() =>
    planRun({ action: 'rollback', pair: boPair('1', '2', '3') }, [...mixed, second], 'backoffice'),
  );
  assert.deepEqual(
    planRun({ action: 'rollback', pair: boPair('a', 'b', 'c') }, [...mixed, second], 'backoffice'),
    {
      previousSafe: null,
      rollbackTarget: null,
    },
  );
  assert.equal(parseStageRecord(first.body, 'api'), null);
  assert.equal(
    matchesRecord(mixed, { sourceCommit: commit('c'), pair: boPair('a', 'b', 'c') }, 'backoffice'),
    true,
  );
  assert.equal(
    gitDeployTag(new Date('2026-11-22T15:30:00Z'), 3, 'backoffice'),
    'deploy-backoffice-20261122-3',
  );
});

// 관측 설정 image 경계(저장소 구조 계획 Owner S5-Q8): 관측 설정 줄 없는 옛 기록(앱 image 셋)도 묶음으로 읽어 지금 쌍·직전 안전 쌍·되돌릴
// 쌍을 낸다. 그 묶음으로 되돌리거나 다시 배포할 때 관측 설정은 지금 serving 묶음의 것이라 입력 관측 설정이 그것과 같아야 한다.
test('the backoffice stage reads records written before the observability config image and keeps the serving config', () => {
  let n = 0;
  const boRelease = (overrides, legacy = false) => {
    n += 1;
    const body = renderStageRecord(boInput(overrides));
    return {
      tagName: `deploy-backoffice-20261201-${n}`,
      createdAt: `2026-12-01T0${n}:00:00Z`,
      tagCommit: commit(String(n)),
      body: legacy ? legacyBody(body) : body,
    };
  };
  const old = boRelease(
    { sourceCommit: commit('1'), pair: boPair('a', 'b', 'c'), previousSafe: boPair('d', 'e', 'f') },
    true,
  );
  assert.doesNotMatch(old.body, /observability-config/u);
  assert.deepEqual(parseStageRecord(old.body, 'backoffice'), {
    action: 'deploy',
    sourceCommit: commit('1'),
    pair: legacyPair('a', 'b', 'c'),
    previousSafe: legacyPair('d', 'e', 'f'),
    executionPath: 'build',
    runtimeManifest: {},
  });
  assert.deepEqual(servingState([old], 'backoffice'), {
    current: legacyPair('a', 'b', 'c'),
    previousSafe: legacyPair('d', 'e', 'f'),
  });
  // 관측 설정 image를 처음 싣는 배포: 옛 지금 묶음이 직전 안전 묶음이 되고 기록에 앱 image 셋으로 남는다.
  const plan = planRun({ action: 'deploy', pair: boPair('1', '2', '3', '4') }, [old], 'backoffice');
  assert.deepEqual(plan.previousSafe, legacyPair('a', 'b', 'c'));
  const firstWithConfig = renderStageRecord(
    boInput({
      pair: boPair('1', '2', '3', '4'),
      previousSafe: plan.previousSafe,
      sourceCommit: commit('2'),
    }),
  );
  assert.deepEqual(
    parseStageRecord(firstWithConfig, 'backoffice').previousSafe,
    legacyPair('a', 'b', 'c'),
  );
  const releases = [old, { ...boRelease({}), body: firstWithConfig, tagCommit: commit('2') }];
  // 옛 묶음으로 되돌리기: 앱 image 셋은 옛 묶음, 관측 설정은 지금 serving 것(4)이어야 한다.
  assert.deepEqual(
    planRun({ action: 'rollback', pair: boPair('a', 'b', 'c', '4') }, releases, 'backoffice'),
    { previousSafe: null, rollbackTarget: null },
  );
  for (const obs of ['9', 'f']) {
    assert.throws(
      () =>
        planRun({ action: 'rollback', pair: boPair('a', 'b', 'c', obs) }, releases, 'backoffice'),
      /previous_safe pair of the latest deploy record/u,
      obs,
    );
  }
  // 두 기록이 모두 옛 형식이면(관측 설정을 모름) 되돌리기를 받지 않는다(host document도 거부).
  assert.throws(() =>
    planRun({ action: 'rollback', pair: boPair('d', 'e', 'f', '4') }, [old], 'backoffice'),
  );
  // dispatch 대조: 옛 기록의 묶음은 관측 설정이 지금 serving 것일 때만 같다.
  assert.equal(
    matchesRecord(
      releases,
      { sourceCommit: commit('1'), pair: boPair('a', 'b', 'c', '4') },
      'backoffice',
    ),
    true,
  );
  assert.equal(
    matchesRecord(
      releases,
      { sourceCommit: commit('1'), pair: boPair('a', 'b', 'c', '9') },
      'backoffice',
    ),
    false,
  );
  // web·api 단계에는 옛 기록 칸이 없다: image 하나가 빠진 기록은 읽지 않는다.
  const apiBody = renderStageRecord(
    input({
      stage: 'api',
      releaseId: 'deploy-api-20261201-1',
      pair: { api: digest('a'), 'api-migrate': digest('b'), 'observability-config': digest('c') },
      sbom: { api: digest('5'), 'api-migrate': digest('6'), 'observability-config': digest('7') },
      previousSafe: null,
    }),
  );
  assert.ok(parseStageRecord(apiBody, 'api'));
  assert.equal(
    parseStageRecord(
      apiBody
        .split('\n')
        .filter((line) => !line.includes('observability-config'))
        .join('\n'),
      'api',
    ),
    null,
  );
});
