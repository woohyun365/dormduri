// 배포 계획(deploy-plan.mjs)의 판정. 표본은 2차 승격 #1081(lockfile만 바뀜: Web 정규화 출력 같음, API `engine.io`·`ws`·
// `cross-spawn`, 백오피스 `cross-spawn`)이다(.artifacts/plans/service-foundation/service-foundation/2026-12-01/ssm-document-loki/
// promotion2/body-final.md Changes). package 판은 그 표본의 모양을 따른 fixture다.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'vitest';
import { fileURLToPath } from 'node:url';

import { pushPaths, triggers } from '../../user-host/scripts/cd-workflow-text.mjs';
import {
  changedPaths,
  decideDeploy,
  DEPLOY_WORKFLOW,
  LOCKFILE,
  ORDER,
  pathspecs,
  planServices,
  SERVICES,
  triggerPaths,
} from './deploy-plan.mjs';
import { manifestDigest, NEXT_VOLATILE, nextLines, overlay } from './runtime-manifest.mjs';

const repoRoot = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const commit = (character) => character.repeat(40);
const packages = (list) => manifestDigest([...list].sort());

// 2차 승격 표본: lockfile만 바뀌었고 API runtime의 engine.io·ws·cross-spawn, 백오피스 API의 cross-spawn 판이 올랐다.
const API_BEFORE = ['@nestjs+core@11.1.0', 'cross-spawn@7.0.5', 'engine.io@6.6.4', 'ws@8.18.0'];
const API_AFTER = ['@nestjs+core@11.1.0', 'cross-spawn@7.0.6', 'engine.io@6.6.5', 'ws@8.18.3'];
const MIGRATE = ['@prisma+client@7.0.0', 'prisma@7.0.0'];
const BACKOFFICE_BEFORE = ['@nestjs+core@11.1.0', 'cross-spawn@7.0.5'];
const BACKOFFICE_AFTER = ['@nestjs+core@11.1.0', 'cross-spawn@7.0.6'];

// Next standalone 출력 표본. 같은 tree의 두 build는 BUILD_ID·preview key·server action key만 다르다. 사용자 Web 배포 build는
// commit SHA를 release로 싣는다.
function nextOutput({ seed, chunk = 'chunk', release = 'comparison' }) {
  const next = 'app/apps/web/.next';
  const file = (path, data) => ({ path, data: Buffer.from(data), type: '0' });
  const id = `build-id-${seed}-0000000000`;
  return overlay([
    [
      file(`${next}/BUILD_ID`, id),
      file(
        `${next}/prerender-manifest.json`,
        JSON.stringify({
          preview: {
            previewModeId: `preview-id-${seed}`,
            previewModeSigningKey: `preview-sign-${seed}`,
            previewModeEncryptionKey: `preview-encrypt-${seed}`,
          },
        }),
      ),
      file(
        `${next}/server/server-reference-manifest.json`,
        JSON.stringify({ encryptionKey: `action-key-${seed}-000000` }),
      ),
      file(`${next}/static/${id}/_buildManifest.js`, `self.__BUILD_MANIFEST={id:"${id}"}`),
      file(`${next}/static/chunks/main.js`, `${chunk};release="${release}"`),
    ],
  ]);
}
const webManifest = (build, rules) => manifestDigest(nextLines(build, '/app', rules));

const record = (sourceCommit, runtimeManifest) => ({ sourceCommit, runtimeManifest });
const decide = (service, { files = [LOCKFILE], serving, now, force = false, maintenance }) =>
  decideDeploy({
    service,
    record: serving === undefined ? record(commit('a'), {}) : serving,
    files,
    manifests: now,
    force,
    maintenance,
  });

test('the second promotion sample skips only Web: its normalized output is the same while API and backoffice packages moved', () => {
  const web = decide('web', {
    serving: record(commit('a'), { web: webManifest(nextOutput({ seed: 'a' })) }),
    now: { web: webManifest(nextOutput({ seed: 'b' })) },
  });
  assert.deepEqual(web.deploy, false, web.reason);
  const api = decide('api', {
    serving: record(commit('a'), { api: packages(API_BEFORE), 'api-migrate': packages(MIGRATE) }),
    now: { api: packages(API_AFTER), 'api-migrate': packages(MIGRATE) },
  });
  assert.equal(api.deploy, true);
  assert.match(api.reason, /runtime manifest of api changed/u);
  const backoffice = decide('backoffice', {
    serving: record(commit('a'), {
      'backoffice-api': packages(BACKOFFICE_BEFORE),
      'backoffice-web': webManifest(nextOutput({ seed: 'c' })),
    }),
    now: {
      'backoffice-api': packages(BACKOFFICE_AFTER),
      'backoffice-web': webManifest(nextOutput({ seed: 'd' })),
    },
  });
  assert.equal(
    backoffice.deploy,
    true,
    'the backoffice bundle deploys because backoffice-api moved',
  );
});

test('a bundled dependency change with the same external packages deploys Web', () => {
  const result = decide('web', {
    serving: record(commit('a'), { web: webManifest(nextOutput({ seed: 'a' })) }),
    now: {
      web: webManifest(nextOutput({ seed: 'b', chunk: 'chunk-built-with-a-new-bundled-version' })),
    },
  });
  assert.equal(result.deploy, true);
});

test('without the server action key rule two builds of one tree differ and deploy', () => {
  const rules = NEXT_VOLATILE.filter(({ name }) => name !== 'serverActionsEncryptionKey');
  const result = decide('web', {
    serving: record(commit('a'), { web: webManifest(nextOutput({ seed: 'a' }), rules) }),
    now: { web: webManifest(nextOutput({ seed: 'b' }), rules) },
  });
  assert.equal(result.deploy, true);
});

// 사용자 Web 배포 image는 commit SHA를 release로 싣는다. 그 출력으로 재면 lockfile만 다른 두 commit도 달라 건너뛰지 못하고,
// release를 고정한 비교용 build로 재면 같다.
test('the user Web manifest comes from the comparison build, not the commit-SHA deploy build', () => {
  const deployBuild = (sha, seed) => webManifest(nextOutput({ seed, release: sha }));
  const comparison = (seed) => webManifest(nextOutput({ seed }));
  assert.equal(
    decide('web', {
      serving: record(commit('a'), { web: deployBuild(commit('a'), 'a') }),
      now: { web: deployBuild(commit('b'), 'b') },
    }).deploy,
    true,
  );
  assert.equal(
    decide('web', {
      serving: record(commit('a'), { web: comparison('a') }),
      now: { web: comparison('b') },
    }).deploy,
    false,
  );
  assert.equal(SERVICES.web.manifests.web.layout, 'web-comparison');
});

test('an image input file other than the lockfile, a missing record or manifest, or a forced run deploys', () => {
  const same = { web: webManifest(nextOutput({ seed: 'a' })) };
  const serving = record(commit('a'), same);
  assert.match(
    decide('web', { serving, now: same, files: [LOCKFILE, 'apps/web/src/app/page.tsx'] }).reason,
    /image input file\(s\) other than pnpm-lock\.yaml changed: apps\/web\/src\/app\/page\.tsx/u,
  );
  assert.equal(decide('web', { serving: null, now: same }).deploy, true);
  assert.equal(decide('web', { serving: record(commit('a'), {}), now: same }).deploy, true);
  assert.equal(decide('web', { serving, now: {} }).deploy, true);
  assert.equal(decide('web', { serving, now: same, files: null }).deploy, true);
  assert.equal(decide('web', { serving, now: same, force: true }).deploy, true);
  assert.equal(decide('web', { serving, now: same, files: [] }).deploy, false);
});

// maintenance 기록 뒤에는 서비스가 내려가 있다. 계획은 다른 단계처럼 배포 입력이 바뀐 승격에서만 부르고(무관한 승격은 그 단계
// 승인 요청을 만들지 않음, 건너뛰는 이유에 CD dispatch로 지금 묶음을 다시 올린다고 적음), 부른 CD의 판정은 serving
// 기록(maintenance를 뺀 마지막 deploy·rollback)과 입력·runtime이 같아도 배포해 서비스를 다시 올린다.
test('a stage whose latest record is maintenance is called only when its inputs changed and is then deployed', () => {
  const same = { web: webManifest(nextOutput({ seed: 'a' })) };
  const serving = record(commit('a'), same);
  assert.equal(decide('web', { serving, now: same, files: [] }).deploy, false);
  const down = decide('web', { serving, now: same, files: [], maintenance: true });
  assert.equal(down.deploy, true);
  assert.match(down.reason, /latest record is maintenance/u);
  const plan = planServices({
    event: 'push',
    serving: () => record(commit('a')),
    changed: (name) => (name === 'backoffice' ? ['apps/backoffice-api/src/main.ts'] : []),
    maintenance: (name) => name !== 'web',
  });
  assert.deepEqual(
    ORDER.map((name) => [name, plan[name].call]),
    [
      ['api', false],
      ['backoffice', true],
      ['web', false],
    ],
  );
  assert.match(
    plan.api.reason,
    /^no deploy input changed .*latest record is maintenance.*CD dispatch deploys the current bundle/u,
  );
  assert.doesNotMatch(plan.web.reason, /maintenance/u);
});

test('the plan calls a service whose deploy inputs changed since its serving record, or that has none', () => {
  const serving = { api: record(commit('a')), backoffice: record(commit('b')), web: null };
  const changed = (service) => (service === 'api' ? [LOCKFILE] : []);
  const plan = planServices({ event: 'push', serving: (name) => serving[name], changed });
  assert.deepEqual(
    ORDER.map((name) => [name, plan[name].call]),
    [
      ['api', true],
      ['backoffice', false],
      ['web', true],
    ],
  );
  assert.match(plan.web.reason, /no serving deploy record/u);
  const unknown = planServices({
    event: 'push',
    serving: () => record(commit('a')),
    changed: () => null,
  });
  assert.ok(
    ORDER.every((name) => unknown[name].call),
    'a commit the plan cannot compare deploys',
  );
});

test('a workflow_dispatch plan calls nothing and a forced deploy calls only the named services', () => {
  const serving = () => record(commit('a'));
  const changed = () => ['apps/web/src/app/page.tsx'];
  const plan = planServices({ event: 'workflow_dispatch', mode: 'plan', serving, changed });
  assert.ok(ORDER.every((name) => !plan[name].call));
  assert.match(plan.web.reason, /^plan only: would call/u);
  const forced = planServices({
    event: 'workflow_dispatch',
    mode: 'deploy',
    services: ['web'],
    serving,
    changed: () => [],
  });
  assert.deepEqual(
    ORDER.map((name) => [name, forced[name].call, forced[name].force]),
    [
      ['api', false, false],
      ['backoffice', false, false],
      ['web', true, true],
    ],
  );
  assert.throws(() => planServices({ event: 'push', services: ['admin'], serving, changed }));
});

test('changed paths compare the serving commit with the head inside the service list only', () => {
  const root = mkdtempSync(join(tmpdir(), 'deploy-plan-'));
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  const write = (path, text) => {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  try {
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'fixture@example.invalid');
    git('config', 'user.name', 'fixture');
    // git starts a detached `git maintenance run --auto` after commit and merge (seen with git 2.55); one still writing in
    // the fixture repository races the cleanup (ENOTEMPTY).
    git('config', 'maintenance.auto', 'false');
    for (const path of [
      LOCKFILE,
      'apps/web/page.tsx',
      'infra/user-host/api/compose.yml',
      'docs/a.md',
    ])
      write(path, 'a\n');
    git('add', '-A');
    git('commit', '-qm', 'base');
    const base = git('rev-parse', 'HEAD');
    for (const path of [LOCKFILE, 'infra/user-host/api/compose.yml', 'docs/a.md'])
      write(path, 'b\n');
    git('commit', '-qam', 'change');
    const head = git('rev-parse', 'HEAD');
    assert.deepEqual(
      changedPaths('web', base, head, root),
      [LOCKFILE],
      'web leaves the API bundle out',
    );
    assert.deepEqual(changedPaths('api', base, head, root), [
      'infra/user-host/api/compose.yml',
      LOCKFILE,
    ]);
    assert.equal(changedPaths('api', commit('f'), head, root), null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the service lists are git pathspecs for the newer-change check and the upper workflow triggers on their union', () => {
  // Web의 user host 입력은 host 설정(compose·ingress·document)만이고 API 묶음(infra/user-host/api)과 구성 요소의 script·test는
  // 빠진다.
  const web = pathspecs('web');
  assert.deepEqual(
    web.filter((spec) => spec.startsWith('infra/user-host')),
    ['infra/user-host/compose.yml', 'infra/user-host/ingress', 'infra/user-host/ssm'],
  );
  for (const name of ORDER) {
    assert.ok(SERVICES[name].paths.includes(DEPLOY_WORKFLOW), name);
    assert.ok(SERVICES[name].paths.includes(SERVICES[name].workflow), name);
    assert.ok(SERVICES[name].paths.includes(LOCKFILE), name);
  }
  const upper = pushPaths(readFileSync(resolve(repoRoot, DEPLOY_WORKFLOW), 'utf8'));
  assert.deepEqual(upper, triggerPaths());
  const tracked = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    cwd: repoRoot,
    encoding: 'utf8',
  })
    .split('\n')
    .filter(Boolean);
  for (const path of tracked)
    assert.equal(
      triggers(path, upper),
      ORDER.some((name) => triggers(path, SERVICES[name].paths)),
      `${path}: the upper workflow triggers exactly when a service list takes the path`,
    );
});

// 보존 data-access library는 두 API image에 들어간다(사용자 API가 봉인하고 백오피스 API가 연다). 사용자 Web image에는 들지 않는다.
test('the retention data-access library is a deploy input of the two APIs', () => {
  const upper = pushPaths(readFileSync(resolve(repoRoot, DEPLOY_WORKFLOW), 'utf8'));
  for (const path of [
    'packages/retention/data-access/package.json',
    'packages/retention/data-access/src/envelope.ts',
  ]) {
    assert.deepEqual(
      ORDER.filter((name) => triggers(path, SERVICES[name].paths)),
      ['api', 'backoffice'],
      path,
    );
    assert.ok(triggers(path, upper), path);
  }
});

// 알림 contract는 두 API image와 사용자 Web image에, 알림 writer library와 문의 library는 두 API image에 들어간다(백오피스 API가 문의에 답하며
// 회원 알림을 쓴다).
test('the notifications contract is a deploy input of the two APIs and Web, the writer and support libraries of the two APIs', () => {
  const upper = pushPaths(readFileSync(resolve(repoRoot, DEPLOY_WORKFLOW), 'utf8'));
  for (const [path, services] of [
    ['packages/notifications/contract/src/notification.ts', ['api', 'backoffice', 'web']],
    ['packages/notifications/data-access/package.json', ['api', 'backoffice']],
    ['packages/notifications/data-access/src/writer.ts', ['api', 'backoffice']],
    ['packages/support/data-access/package.json', ['api', 'backoffice']],
    ['packages/support/data-access/src/operator-actions.ts', ['api', 'backoffice']],
    ['packages/moderation/data-access/src/active-terms.ts', ['api', 'backoffice']],
    ['packages/moderation/util/src/text-moderation.ts', ['api', 'backoffice']],
    ['packages/product-metrics/contract/src/metrics.ts', ['api', 'backoffice', 'web']],
  ]) {
    assert.deepEqual(
      ORDER.filter((name) => triggers(path, SERVICES[name].paths)),
      services,
      path,
    );
    assert.ok(triggers(path, upper), path);
  }
});

// 제재 장부 library는 백오피스 API만 쓰고, 신고 상태와 조치 이름 규칙은 두 API가 함께 쓴다.
test('the safety data-access library is a deploy input of the backoffice alone, the safety rules of both APIs', () => {
  const upper = pushPaths(readFileSync(resolve(repoRoot, DEPLOY_WORKFLOW), 'utf8'));
  for (const [path, services] of [
    ['packages/safety/data-access/package.json', ['backoffice']],
    ['packages/safety/data-access/src/sanctions.ts', ['backoffice']],
    ['packages/matching/data-access/package.json', ['backoffice']],
    ['packages/matching/data-access/src/nickname-snapshots.ts', ['backoffice']],
    ['packages/safety/util/src/report-status.ts', ['api', 'backoffice']],
  ]) {
    assert.deepEqual(
      ORDER.filter((name) => triggers(path, SERVICES[name].paths)),
      services,
      path,
    );
    assert.ok(triggers(path, upper), path);
  }
});

// 계정 data-access library는 그것을 쓰는 두 API image에 들어간다.
test('the account data-access library is a deploy input of the user API and the backoffice', () => {
  const upper = pushPaths(readFileSync(resolve(repoRoot, DEPLOY_WORKFLOW), 'utf8'));
  for (const path of [
    'packages/account/data-access/package.json',
    'packages/account/data-access/src/member-detail.ts',
  ]) {
    assert.deepEqual(
      ORDER.filter((name) => triggers(path, SERVICES[name].paths)),
      ['api', 'backoffice'],
      path,
    );
    assert.ok(triggers(path, upper), path);
  }
});

// 구성 요소 안에 함께 두는 test·검사 script·runbook과 Nx project 설정은 배포 입력이 아니다. 배포 입력은 image 입력과 host 설정만이라
// 구성 요소 디렉터리 전체 glob으로 넓히면 여기서 실패한다.
test('no component test, script, runbook or project file is a deploy input of any service', () => {
  const COMPONENT_TOOLING =
    /^infra\/[^/]+\/(?:test|scripts|runbooks)\/|^infra\/[^/]+\/project\.json$/u;
  for (const name of ORDER) {
    const files = execFileSync('git', ['ls-files', '--', ...pathspecs(name)], {
      cwd: repoRoot,
      encoding: 'utf8',
    })
      .split('\n')
      .filter(Boolean);
    assert.ok(
      files.some((path) => path.startsWith('infra/')),
      `${name} takes host settings`,
    );
    assert.deepEqual(
      files.filter((path) => COMPONENT_TOOLING.test(path)),
      [],
      name,
    );
  }
});
