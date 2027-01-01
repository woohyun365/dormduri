#!/usr/bin/env node
// main 배포 계획(저장소 구조 계획 Phase S5b, Owner S5-Q1·S5-Q5·S5-Q7·S5-Q9). 상위 배포 workflow(.github/workflows/deploy.yml)가 main
// push마다 서비스별로 지금 serving 중인 배포 기록(마지막 deploy·rollback Release의 source commit)과 이 commit을 비교해 배포 입력
// 경로가 바뀐 서비스의 CD만 부른다. 부른 CD는 build 뒤 lockfile 밖 배포 입력 파일 차이와 image runtime manifest
// (infra/release/scripts/runtime-manifest.mjs) 차이를 보고, 둘 다 같으면 deploy·tag·record job을 건너뛴다(승인 요청 없음).
// 기준 기록이 없거나 그 기록에 manifest 줄이 없으면 배포한다. 서비스별 배포 입력 경로 목록은 이 파일이 원본이다: 상위 workflow
// `on.push.paths`는 그 합집합이고, 승인 대기 중 더 새 변경 확인(infra/user-host/scripts/deploy-inputs-current.sh)도 이 목록을
// 읽는다. CD 계약 test 셋이 목록을 Dockerfile COPY·document 원본과 대조한다.
//
//   node infra/release/scripts/deploy-plan.mjs paths <api|backoffice|web>          git pathspec, 한 줄에 하나
//   node infra/release/scripts/deploy-plan.mjs plan --head=<sha> --event=<push|workflow_dispatch> [--mode=plan|deploy] [--services="api web"]
//   node infra/release/scripts/deploy-plan.mjs decide --service=<…> --head=<sha> --layouts=<OCI layout 디렉터리> [--force=true]
// plan·decide는 GITHUB_OUTPUT 형식 줄을 stdout에, 판정 이유를 GITHUB_STEP_SUMMARY(있으면)에 쓴다. 환경: GH_TOKEN,
// GITHUB_REPOSITORY(배포 기록 Release 읽기, contents: read).
import { appendFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { inMaintenance, readReleases, servingRecord } from './release-record.mjs';
import { runtimeManifest } from './runtime-manifest.mjs';

export const DEPLOY_WORKFLOW = '.github/workflows/deploy.yml';
export const LOCKFILE = 'pnpm-lock.yaml';
const COMMON_ACTIONS = [
  'cd-assume-role',
  'cd-confirm-sbom',
  'cd-deploy-tag',
  'cd-document-hash',
  'cd-host-command',
  'cd-oci-build',
  'cd-oci-push',
  'cd-registry-login',
  'cd-stage-record',
  'cd-verify-provenance',
];
const SMOKE_ACTIONS = ['cd-external-smoke', 'cd-smoke-recover'];
const actions = (names) => names.sort().map((name) => `.github/actions/${name}/**`);

// 서비스마다 CD workflow, 배포 기록 stage, 배포 입력 경로(GitHub `paths` 형식, `!`은 그 서비스 목록 안의 제외), image별 runtime
// manifest 종류와 image 안 경로. 배포 입력은 그 CD가 build하는 image의 Dockerfile·COPY 원본·.dockerignore, 그 CD가 대조하는
// SSM document의 원본·생성본, 그 CD와 그것이 부르는 CD 공통 단계 action, 상위 배포 workflow다.
export const SERVICES = Object.freeze({
  api: Object.freeze({
    stage: 'api',
    workflow: '.github/workflows/api-cd.yml',
    paths: Object.freeze([
      'apps/api/**',
      'packages/database/**',
      'packages/legal/contract/**',
      'packages/legal/util/**',
      'packages/profile/contract/**',
      'packages/profile/util/**',
      'packages/account/contract/**',
      'packages/account/data-access/**',
      'packages/notifications/contract/**',
      'packages/notifications/data-access/**',
      'packages/product-metrics/contract/**',
      'packages/retention/data-access/**',
      'packages/safety/contract/**',
      'packages/safety/util/**',
      'packages/shared/**',
      'packages/support/data-access/**',
      'packages/moderation/data-access/**',
      'packages/moderation/util/**',
      'packages/tsconfig/**',
      'packages/eslint-config/package.json',
      'package.json',
      LOCKFILE,
      'pnpm-workspace.yaml',
      '.dockerignore',
      'apps/api/docker/**',
      'infra/database/*.sh',
      'infra/database/README.md',
      'infra/user-host/api/compose.yml',
      'infra/user-host/api/ssm/**',
      'infra/user-host/ssm/lib.sh',
      'infra/observability/Dockerfile',
      'infra/observability/compose.images.yml',
      'infra/observability/alloy/config.alloy',
      'infra/observability/alloy/pipeline.alloy',
      'infra/observability/loki/loki.yml',
      'infra/observability/loki/rules/**',
      'infra/observability/prometheus/prometheus.production.yml',
      'infra/observability/prometheus/rules/**',
      'infra/observability/alertmanager/alertmanager.production.yml',
      'infra/observability/alertmanager/templates/**',
      'infra/observability/grafana/provisioning/**',
      'infra/observability/grafana/dashboards/**',
      'infra/observability/gateway/**',
      '.github/workflows/api-cd.yml',
      DEPLOY_WORKFLOW,
      ...actions([...COMMON_ACTIONS, ...SMOKE_ACTIONS]),
    ]),
    manifests: Object.freeze({
      api: { kind: 'packages', root: '/app/node_modules/.pnpm' },
      'api-migrate': { kind: 'packages', root: '/app/packages/database/node_modules/.pnpm' },
    }),
  }),
  backoffice: Object.freeze({
    stage: 'backoffice',
    workflow: '.github/workflows/backoffice-cd.yml',
    paths: Object.freeze([
      'apps/backoffice-api/**',
      'apps/backoffice-web/**',
      'packages/database/**',
      'packages/legal/contract/**',
      'packages/legal/util/**',
      'packages/profile/contract/**',
      'packages/account/contract/**',
      'packages/account/data-access/**',
      'packages/notifications/contract/**',
      'packages/notifications/data-access/**',
      'packages/product-metrics/contract/**',
      'packages/retention/data-access/**',
      'packages/safety/contract/**',
      'packages/safety/data-access/**',
      'packages/matching/data-access/**',
      'packages/safety/util/**',
      'packages/shared/**',
      'packages/support/data-access/**',
      'packages/moderation/data-access/**',
      'packages/moderation/util/**',
      'packages/tsconfig/**',
      'packages/eslint-config/**',
      'package.json',
      LOCKFILE,
      'pnpm-workspace.yaml',
      '.dockerignore',
      'apps/api/docker/rds-ca-bundle.sha256',
      'infra/backoffice-host/compose.yml',
      'infra/backoffice-host/alloy/**',
      'infra/backoffice-host/ingress/**',
      'infra/backoffice-host/ssm/**',
      'apps/backoffice-api/docker/**',
      'apps/backoffice-web/docker/**',
      'infra/user-host/api/ssm/secret_bundle.py',
      '.github/workflows/backoffice-cd.yml',
      DEPLOY_WORKFLOW,
      ...actions([...COMMON_ACTIONS]),
    ]),
    manifests: Object.freeze({
      'backoffice-api': { kind: 'packages', root: '/app/node_modules/.pnpm' },
      'backoffice-web': { kind: 'next', root: '/app' },
    }),
  }),
  web: Object.freeze({
    stage: 'web',
    workflow: '.github/workflows/web-cd.yml',
    paths: Object.freeze([
      'apps/web/**',
      'packages/legal/contract/**',
      'packages/legal/util/**',
      'packages/profile/contract/**',
      'packages/profile/util/**',
      'packages/account/contract/**',
      'packages/notifications/contract/**',
      'packages/product-metrics/contract/**',
      'packages/safety/contract/**',
      'packages/shared/**',
      'packages/tsconfig/**',
      'packages/eslint-config/**',
      'package.json',
      LOCKFILE,
      'pnpm-workspace.yaml',
      'apps/web/scripts/prepare-next-standalone.mjs',
      '.dockerignore',
      'apps/web/docker/**',
      'infra/user-host/compose.yml',
      'infra/user-host/ingress/**',
      'infra/user-host/ssm/**',
      '.github/workflows/web-cd.yml',
      DEPLOY_WORKFLOW,
      ...actions([...COMMON_ACTIONS, ...SMOKE_ACTIONS]),
    ]),
    // 사용자 Web은 배포 image가 commit SHA를 build 인자로 받아 출력이 commit마다 다르므로, release 값만 고정한 비교용 build
    // (web-cd build job의 `web-comparison` layout)으로 잰다.
    manifests: Object.freeze({
      web: { kind: 'next', root: '/app', layout: 'web-comparison' },
    }),
  }),
});
// 상위 workflow가 부르는 순서(api migrate·rollout → backoffice → web).
export const ORDER = Object.freeze(['api', 'backoffice', 'web']);

// GitHub `paths` 형식 → git pathspec(`dir/**` → `dir`, `!x/**` → `:(exclude)x`).
export const pathspecs = (service) =>
  SERVICES[service].paths.map((path) =>
    path.replace(/\/\*\*$/u, '').replace(/^!(.*)$/u, ':(exclude)$1'),
  );

// 상위 workflow `on.push.paths`: 서비스 목록의 합집합. 한 서비스 목록 안의 `!` 제외는 그 서비스에만 걸리므로 합집합에 두지
// 않는다(제외한 경로는 다른 서비스 목록이 받는다, deploy-plan.test.mjs가 tracked 파일로 본다).
export const triggerPaths = () => [
  ...new Set(
    ORDER.flatMap((service) => SERVICES[service].paths.filter((path) => !path.startsWith('!'))),
  ),
];

// plan job 판정. `serving(service)`는 그 stage의 지금 serving 기록(없으면 null), `changed(service, base)`는 기준 commit 대비 바뀐
// 배포 입력 경로 목록(비교하지 못하면 null), `maintenance(service)`는 그 stage의 가장 최근 기록이 maintenance인지다. 서비스가
// 내려가 있어도 다른 단계처럼 배포 입력이 바뀐 승격에서만 부르고(부르면 배포 판정이 배포한다), 입력이 같으면 건너뛰는 이유에
// CD dispatch `deploy`로 지금 묶음을 다시 올린다고 적는다(상위 workflow 강제 배포는 마지막 build 경로 배포와 같은 commit이면
// tag immutability로 push에서 멈춘다). 결과: 서비스마다 { call, force, reason }.
export function planServices({
  event,
  mode = 'deploy',
  services = [],
  serving,
  changed,
  maintenance = () => false,
}) {
  const forced = new Set(services);
  for (const name of forced)
    if (!Object.hasOwn(SERVICES, name)) throw new Error(`unknown service: ${name}`);
  if (event === 'workflow_dispatch' && !['plan', 'deploy'].includes(mode))
    throw new Error(`unknown mode: ${mode}`);
  return Object.fromEntries(
    ORDER.map((name) => {
      const record = serving(name);
      const paths = record ? changed(name, record.sourceCommit) : null;
      let decision;
      if (event === 'workflow_dispatch' && mode === 'deploy')
        decision = forced.has(name)
          ? { call: true, force: true, reason: 'forced by the workflow_dispatch input' }
          : { call: false, force: false, reason: 'not named in the workflow_dispatch input' };
      else if (!record) decision = { call: true, force: false, reason: 'no serving deploy record' };
      else if (paths === null)
        decision = {
          call: true,
          force: false,
          reason: `cannot compare with the serving commit ${record.sourceCommit}`,
        };
      else if (paths.length)
        decision = {
          call: true,
          force: false,
          reason: `${paths.length} deploy input file(s) changed since ${record.sourceCommit}: ${paths.slice(0, 5).join(', ')}`,
        };
      else
        decision = {
          call: false,
          force: false,
          reason: `no deploy input changed since ${record.sourceCommit}${
            maintenance(name)
              ? ' (the latest record is maintenance: the service stays down until the CD dispatch deploys the current bundle again)'
              : ''
          }`,
        };
      if (event === 'workflow_dispatch' && mode === 'plan')
        decision = {
          ...decision,
          call: false,
          reason: `plan only: would ${decision.call ? 'call' : 'skip'} (${decision.reason})`,
        };
      return [name, decision];
    }),
  );
}

// CD build 뒤 판정. `files`는 기준 commit 대비 바뀐 배포 입력 파일(비교하지 못하면 null), `manifests`는 이번 build의
// { image: digest }, `maintenance`는 그 stage의 가장 최근 기록이 maintenance인지다. 결과: { deploy, reason }.
export function decideDeploy({
  service,
  record,
  files,
  manifests,
  force = false,
  maintenance = false,
}) {
  const expected = Object.keys(SERVICES[service].manifests);
  if (force) return { deploy: true, reason: 'forced by the workflow_dispatch input' };
  if (!record) return { deploy: true, reason: 'no serving deploy record' };
  if (maintenance)
    return {
      deploy: true,
      reason: 'the latest record is maintenance: the service stays down until a deploy',
    };
  if (files === null)
    return {
      deploy: true,
      reason: `cannot compare with the serving commit ${record.sourceCommit}`,
    };
  const inputs = files.filter((path) => path !== LOCKFILE);
  if (inputs.length)
    return {
      deploy: true,
      reason: `${inputs.length} image input file(s) other than ${LOCKFILE} changed: ${inputs.slice(0, 5).join(', ')}`,
    };
  for (const image of expected) {
    if (!manifests[image])
      return { deploy: true, reason: `no runtime manifest for ${image} in this build` };
    const serving = record.runtimeManifest?.[image];
    if (!serving)
      return { deploy: true, reason: `the serving record has no runtime manifest for ${image}` };
    if (serving !== manifests[image])
      return {
        deploy: true,
        reason: `the runtime manifest of ${image} changed (${serving} -> ${manifests[image]})`,
      };
  }
  return {
    deploy: false,
    reason: files.length
      ? `only ${LOCKFILE} changed and every runtime manifest equals the serving record`
      : 'no image input changed since the serving record',
  };
}

// 기준 commit..head에서 그 서비스 배포 입력 경로 가운데 바뀐 tracked 파일. 비교하지 못하면(기준 commit 없음) null.
export function changedPaths(service, base, head, cwd = process.cwd()) {
  const result = spawnSync(
    'git',
    ['diff', '--name-only', base, head, '--', ...pathspecs(service)],
    {
      cwd,
      encoding: 'utf8',
    },
  );
  if (result.status !== 0) return null;
  return result.stdout.split('\n').filter(Boolean);
}

const summary = (lines) => {
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, argument] = process.argv.slice(2);
  const option = (name) =>
    process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3);
  if (command === 'paths') {
    if (!Object.hasOwn(SERVICES, argument ?? '')) {
      console.error(`unknown service: ${argument}`);
      process.exit(2);
    }
    console.log(pathspecs(argument).join('\n'));
  } else if (command === 'plan') {
    const head = option('head');
    const releases = Object.fromEntries(
      ORDER.map((name) => [name, readReleases({ stage: SERVICES[name].stage })]),
    );
    const records = Object.fromEntries(
      ORDER.map((name) => [name, servingRecord(releases[name], SERVICES[name].stage)]),
    );
    const plan = planServices({
      event: option('event'),
      mode: option('mode') ?? 'deploy',
      services: (option('services') ?? '').split(/[\s,]+/u).filter(Boolean),
      serving: (name) => records[name],
      changed: (name, base) => changedPaths(name, base, head),
      maintenance: (name) => inMaintenance(releases[name], SERVICES[name].stage),
    });
    for (const name of ORDER)
      console.log(`${name}=${plan[name].call}\n${name}_force=${plan[name].force}`);
    summary([
      '## Deploy plan',
      '',
      '| service | call | reason |',
      '| --- | --- | --- |',
      ...ORDER.map(
        (name) => `| ${name} | ${plan[name].call ? 'yes' : 'no'} | ${plan[name].reason} |`,
      ),
    ]);
  } else if (command === 'decide') {
    // build job 끝: 이번 build의 OCI layout(`<layouts>/<image>.oci`)에서 runtime manifest를 재고 serving 기록과 비교한다.
    const service = option('service');
    if (!Object.hasOwn(SERVICES, service ?? '')) {
      console.error(`unknown service: ${service}`);
      process.exit(2);
    }
    const { stage, manifests: kinds } = SERVICES[service];
    const manifests = Object.fromEntries(
      Object.entries(kinds).map(([image, { kind, root, layout }]) => [
        image,
        runtimeManifest(kind, `${option('layouts')}/${layout ?? image}.oci`, root).digest,
      ]),
    );
    const releases = readReleases({ stage });
    const record = servingRecord(releases, stage);
    const files = record ? changedPaths(service, record.sourceCommit, option('head')) : null;
    const decision = decideDeploy({
      service,
      record,
      files,
      manifests,
      force: option('force') === 'true',
      maintenance: inMaintenance(releases, stage),
    });
    console.log(`deploy=${decision.deploy}`);
    for (const [image, digest] of Object.entries(manifests))
      console.log(`manifest_${image.replaceAll('-', '_')}=${digest}`);
    summary([
      `## ${service} deploy decision`,
      '',
      `- ${decision.deploy ? 'deploy' : 'skip'}: ${decision.reason}`,
      ...Object.entries(manifests).map(
        ([image, digest]) => `- runtime manifest dormduri/${image}: ${digest}`,
      ),
    ]);
  } else {
    console.error(
      'usage: deploy-plan.mjs paths <service> | plan --head=… --event=… | decide --service=… --head=… --layouts=…',
    );
    process.exit(2);
  }
}
