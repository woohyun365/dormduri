// backoffice-cd.yml의 결정적 검사(backoffice-foundation D-BF16, api-cd와 같은 신뢰 구조). 실제 AWS·GitHub 동작은 백오피스 단계
// 첫 실행이 확인하고, 여기서는 workflow 글이 신뢰 경계를 지키는지 본다: job별 권한과 environment, 백오피스 host 직렬화, schema
// gate 순서, attestation 이름·조건, provenance·SBOM·기록·document hash가 host 명령보다 앞섬, role secret 위치와 mask, 외부 smoke
// 없음, 단계 기록 helper의 backoffice stage 호출, 배포 입력 경로 목록(배포 계획 infra/release/scripts/deploy-plan.mjs 원본)과
// 배포 입력(배포 입력 파일마다 걸림, 목록은 그 밖을 걸지 않음).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'vitest';
import { fileURLToPath } from 'node:url';

import { DEPLOY_WORKFLOW, pathspecs, SERVICES } from '../../release/scripts/deploy-plan.mjs';
import {
  copySources,
  evaluate,
  jobs,
  permissions,
  buildImages,
  localActions,
  pairs,
  readWorkflow,
  runScript,
  stepIndex,
  stepEnv,
  pathMatches,
  steps,
  triggers,
} from '../../user-host/scripts/cd-workflow-text.mjs';
import { BACKOFFICE_SMOKE, STAGES } from '../../release/scripts/release-record.mjs';
import { SECRET_BUNDLE_PATH } from '../../user-host/scripts/ssm-document.mjs';
import {
  ALLOY_CONFIG_PATH,
  BOOTSTRAP_DOCUMENT_PATH,
  BOOTSTRAP_SCRIPT_PATH,
  COMPOSE_PATH,
  DEPLOY_DOCUMENT_NAME,
  DEPLOY_DOCUMENT_PATH,
  DEPLOY_SCRIPT_PATH,
  LIB_PATH,
  OWNER_RECOVERY_DOCUMENT_PATH,
  OWNER_RECOVERY_SCRIPT_PATH,
  SECRET_CONTRACT_PATH,
} from './ssm-document.mjs';

const repoRoot = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const read = (path) => readFileSync(resolve(repoRoot, path), 'utf8');
// composite action(.github/actions/cd-*)까지 펼친 글이다(cd-workflow-text.mjs readWorkflow).
const workflow = readWorkflow(repoRoot, '.github/workflows/backoffice-cd.yml');
const apiWorkflow = readWorkflow(repoRoot, '.github/workflows/api-cd.yml');
const JOBS = jobs(workflow);
const API_JOBS = jobs(apiWorkflow);
const IMAGES = STAGES.backoffice.images;
const step = (job, name) => {
  const found = steps(JOBS[job]).find((entry) => entry.name === name);
  assert.ok(found, `${job}: ${name}`);
  return found;
};

test('only the designated jobs hold write scopes and only deploy references the production-backoffice environment', () => {
  assert.match(workflow, /^permissions:\n {2}contents: read\n\n/mu);
  assert.deepEqual(Object.keys(JOBS), ['build', 'schema', 'deploy', 'tag', 'record']);
  for (const name of ['build', 'deploy', 'tag', 'record'])
    assert.deepEqual(permissions(JOBS[name]), permissions(API_JOBS[name]), name);
  // schema gate는 API 배포 기록 Release만 읽는다(workflow run 조회 없음).
  assert.deepEqual(permissions(JOBS.schema), { contents: 'read' });
  assert.match(JOBS.deploy, /^ {4}environment: production-backoffice$/mu);
  for (const name of ['build', 'schema', 'tag', 'record'])
    assert.doesNotMatch(JOBS[name], /environment:/u, name);
});

// 직접 dispatch 실행은 workflow 단위로 백오피스 host group에 줄 서고, 상위 배포 workflow가 부르면 부르는 job이 그 group을 잡는다
// (infra/release/scripts/deploy-workflow-contract.test.mjs).
test('backoffice-cd has its own host concurrency group that never cancels a running deploy', () => {
  const group = (source) =>
    /^concurrency:\n {2}group: (.+)\n {2}cancel-in-progress: false$/mu.exec(source)?.[1];
  const direct = { github: { event_name: 'workflow_dispatch', run_id: '9' }, inputs: {} };
  const called = { github: { event_name: 'push', run_id: '9' }, inputs: { build: true } };
  assert.equal(evaluate(group(workflow), direct), 'backoffice-host-production');
  assert.equal(evaluate(group(apiWorkflow), direct), 'user-host-production');
  for (const value of [evaluate(group(workflow), called), evaluate(group(apiWorkflow), called)])
    assert.ok(!/host-production/u.test(value), value);
  assert.doesNotMatch(Object.values(JOBS).join('\n'), /concurrency:/u);
});

test('every assumed role ID is masked by the same script as api-cd before the action prints it', () => {
  const apiMaskStep = steps(API_JOBS.build).find(
    ({ name }) => name === 'Mask the account part of the role ID',
  );
  assert.ok(apiMaskStep, 'api-cd build masks the role ID before it assumes the role');
  const apiMask = runScript(apiMaskStep.body);
  const roles = {};
  for (const [name, job] of Object.entries(JOBS)) {
    const list = steps(job);
    list.forEach((entry, position) => {
      if (!/configure-aws-credentials@/u.test(entry.body)) return;
      assert.match(entry.body, /mask-aws-account-id: true/u, `${name}: ${entry.name}`);
      const secret = /role-to-assume: \$\{\{ secrets\.([A-Z_]+) \}\}/u.exec(entry.body)[1];
      roles[name] = secret;
      const mask = list[position - 1];
      assert.equal(mask?.name, 'Mask the account part of the role ID', `${name}: ${entry.name}`);
      assert.ok(mask.body.includes(`ROLE_ARN: \${{ secrets.${secret} }}`), name);
      assert.equal(runScript(mask.body), apiMask, name);
    });
    const login = stepIndex(list, /amazon-ecr-login@/u);
    if (login < 0) continue;
    assert.equal(list[login - 1].name, 'Mask the registry host', name);
    assert.doesNotMatch(list[login - 1].body, /env:/u, name);
  }
  assert.deepEqual(roles, {
    build: 'AWS_BACKOFFICE_PUBLISH_ROLE_ARN',
    deploy: 'AWS_BACKOFFICE_DEPLOY_ROLE_ARN',
    tag: 'AWS_BACKOFFICE_PUBLISH_ROLE_ARN',
  });
  assert.doesNotMatch(workflow, /secrets\.(?!AWS_BACKOFFICE_(?:PUBLISH|DEPLOY)_ROLE_ARN\b)/u);
  assert.doesNotMatch(workflow, /\$\{\{\s*vars\./u);
});

test('the build job builds the four images with the api-cd tool pins and scans them before push', () => {
  for (const name of ['BUILDKIT_IMAGE', 'SBOM_SCANNER_IMAGE']) {
    const pin = new RegExp(`^ {2}${name}: (\\S+)$`, 'mu');
    assert.equal(pin.exec(workflow)[1], pin.exec(apiWorkflow)[1], name);
  }
  const postgres = /^ {8}image: (postgres:\S+)$/mu;
  assert.equal(postgres.exec(JOBS.build)[1], postgres.exec(API_JOBS.build)[1]);
  // cd-oci-build는 `images` 줄(이름, build context, Dockerfile·target)마다 같은 build 명령 하나를 돈다.
  const buildStep = step('build', 'Build the images as OCI layouts with an SBOM').body;
  const build = runScript(buildStep);
  assert.equal(stepEnv(buildStep).BUILDER, 'backoffice-cd');
  assert.deepEqual(
    buildImages(stepEnv(buildStep).IMAGES).map(({ name, file, target, context }) => [
      name,
      file,
      target,
      context,
    ]),
    [
      ['backoffice-api', 'apps/backoffice-api/docker/Dockerfile', 'runtime', '.'],
      ['backoffice-web', 'apps/backoffice-web/docker/Dockerfile', 'runtime', '.'],
      [
        'backoffice-ingress',
        'infra/backoffice-host/ingress/Dockerfile',
        undefined,
        'infra/backoffice-host/ingress',
      ],
      [
        'backoffice-observability-config',
        'infra/backoffice-host/alloy/Dockerfile',
        undefined,
        'infra/backoffice-host/alloy',
      ],
    ],
  );
  assert.ok(
    build.includes('--output "type=oci,dest=$RUNNER_TEMP/$name.oci,tar=false" "$context"\n'),
  );
  assert.equal(
    (build.match(/--attest "type=sbom,generator=\$SBOM_SCANNER_IMAGE" --provenance=false/gu) ?? [])
      .length,
    1,
  );
  const list = steps(JOBS.build);
  const scan = stepIndex(list, /image-secret-scan\.mjs/u);
  assert.ok(
    scan > stepIndex(list, /docker buildx build/u) && scan < stepIndex(list, /skopeo copy/u),
  );
  assert.deepEqual(
    buildImages(stepEnv(list[scan].body).IMAGES).map(({ name }) => name),
    [...IMAGES],
  );
  assert.match(runScript(list[scan].body), /layouts\+=\("\$RUNNER_TEMP\/\$name\.oci"\)/u);
  // 생성 step은 api-cd의 것과 같고 NODE_IMAGE만 백오피스 API Dockerfile에서 읽는다.
  const generate = (source) =>
    runScript(steps(source).find(({ name }) => name.startsWith('Generate the Prisma client')).body);
  assert.equal(
    generate(JOBS.build),
    generate(API_JOBS.build)
      .replace('apps/api/docker/Dockerfile', 'apps/backoffice-api/docker/Dockerfile')
      .replace('The API Dockerfile', 'The backoffice API Dockerfile'),
  );
});

test('the schema gate runs on the build path before the approval and the deploy job needs it', () => {
  assert.match(JOBS.schema, /^ {4}needs: build$/mu);
  assert.match(
    JOBS.schema,
    /^ {4}if: \$\{\{ inputs\.build && needs\.build\.result == 'success' && needs\.build\.outputs\.deploy == 'true' \}\}$/mu,
  );
  assert.match(
    step('schema', 'Check the schema against the last build path API deploy').body,
    /run: node infra\/backoffice-host\/scripts\/schema-gate\.mjs --sha="\$GITHUB_SHA"$/mu,
  );
  assert.match(JOBS.schema, /fetch-depth: 0/u);
  assert.match(JOBS.deploy, /^ {4}needs: \[build, schema\]$/mu);
  assert.match(
    JOBS.deploy,
    /!inputs\.build && github\.event_name == 'workflow_dispatch' \|\| needs\.build\.result == 'success' && needs\.build\.outputs\.deploy == 'true' && needs\.schema\.result == 'success'/u,
  );
  assert.match(JOBS.deploy, /github\.ref == 'refs\/heads\/main'/u);
});

test('attestations are made only on the build path, after approval, with literal subject names and the build digests', () => {
  const list = steps(JOBS.deploy);
  const attests = list.filter(({ body }) => /actions\/attest@/u.test(body));
  assert.equal(attests.length, 4);
  IMAGES.forEach((name, index) => {
    const { body } = attests[index];
    assert.match(body, /if: \$\{\{ inputs\.build \}\}/u);
    assert.match(body, new RegExp(`subject-name: dormduri/${name}$`, 'mu'));
    assert.match(
      body,
      new RegExp(
        `subject-digest: \\$\\{\\{ needs\\.build\\.outputs\\.${name.replaceAll('-', '_')}_digest \\}\\}`,
        'u',
      ),
    );
    assert.match(body, /push-to-registry: false/u);
  });
  assert.ok(list.indexOf(attests[0]) > stepIndex(list, /deploy-inputs-current\.sh/u));
});

test('freshness, provenance, SBOM, deploy records and the document hash are checked before the host gets anything', () => {
  const list = steps(JOBS.deploy);
  const order = [
    /deploy-inputs-current\.sh "\$GITHUB_SHA" origin\/main backoffice$/mu,
    /actions\/attest@/u,
    /gh attestation verify/u,
    /check-sbom/u,
    /release-record\.mjs plan --stage=backoffice/u,
    /describe-document --name "\$DEPLOY_DOCUMENT"/u,
    /ssm-send\.sh "\$ACTION" "\$\{digests\[@\]\}" "\$HASH"/u,
  ].map((pattern) => stepIndex(list, pattern));
  // host 명령은 네 digest를 document parameter 순서(앱 셋, 관측 설정)로 넘긴다.
  assert.equal(
    stepEnv(list.at(order.at(-1)).body).DIGESTS,
    IMAGES.map((name) => `\${{ steps.request.outputs.${name.replaceAll('-', '_')}_digest }}`).join(
      ' ',
    ),
  );
  assert.ok(
    order.every((index) => index >= 0),
    JSON.stringify(order),
  );
  assert.deepEqual(
    [...order].sort((a, b) => a - b),
    order,
  );
  const verifyStep = step('deploy', 'Verify the provenance of the images').body;
  const verify = runScript(verifyStep);
  assert.match(
    verify,
    /--signer-workflow "\$GITHUB_REPOSITORY\/\.github\/workflows\/\$SIGNER_WORKFLOW"/u,
  );
  assert.equal(stepEnv(verifyStep).SIGNER_WORKFLOW, 'backoffice-cd.yml');
  assert.match(verify, /--source-ref refs\/heads\/main/u);
  assert.match(verify, /--deny-self-hosted-runners/u);
  assert.deepEqual(
    pairs(stepEnv(verifyStep).DIGESTS),
    IMAGES.map((name) => [
      name,
      `\${{ steps.request.outputs.${name.replaceAll('-', '_')}_digest }}`,
    ]),
  );
  // 앱 image 셋은 언제나 한 source commit이고, 관측 설정만 dispatch에서 다를 수 있다(기록 대조가 지금 serving 것인지 본다).
  assert.equal(stepEnv(verifyStep).DISPATCH_MAY_DIFFER, 'backoffice-observability-config');
  assert.deepEqual(STAGES.backoffice.legacyImages, ['backoffice-observability-config']);
  assert.match(workflow, new RegExp(`^ {2}DEPLOY_DOCUMENT: ${DEPLOY_DOCUMENT_NAME}$`, 'mu'));
  const hash = step('deploy', 'Check the deploy document hash').body;
  assert.ok(hash.includes('sha256sum "$DOCUMENT_PATH" '));
  assert.equal(stepEnv(hash).DOCUMENT_PATH, DEPLOY_DOCUMENT_PATH);
});

test('there is no external smoke: the record smoke is the host smoke summary the stage record accepts', () => {
  assert.doesNotMatch(
    workflow,
    /external-smoke|--mode=serving|Roll back after a failed external smoke/u,
  );
  assert.equal(
    /echo "summary=(.+)" >> "\$GITHUB_OUTPUT"$/mu.exec(
      step('deploy', 'Record the host smoke summary').body,
    )[1],
    BACKOFFICE_SMOKE,
  );
  const list = steps(JOBS.deploy);
  assert.equal(stepIndex(list, /summary=host smoke/u), stepIndex(list, /ssm-send\.sh/u) + 1);
});

test('every record helper call names the backoffice stage and every deploy output it reads exists', () => {
  // composite action 안 호출은 `--stage="$STAGE"`이고 그 step env의 STAGE가 단계다.
  const calls = Object.values(JOBS)
    .flatMap(steps)
    .flatMap(({ body }) =>
      [...body.matchAll(/release-record\.mjs (plan|match|record|tags)\b[^\n]*/gu)].map(([line]) =>
        line.replace('--stage="$STAGE"', `--stage=${stepEnv(body).STAGE}`),
      ),
    );
  assert.equal(calls.length, 4);
  for (const line of calls) assert.match(line, /--stage=backoffice/u, line);
  const outputs = new Set(
    [...JOBS.deploy.matchAll(/^ {6}([a-z_]+): \$\{\{ steps\./gmu)].map((m) => m[1]),
  );
  for (const job of ['tag', 'record'])
    for (const [, name] of JOBS[job].matchAll(/needs\.deploy\.outputs\.([a-z_]+)/gu))
      assert.ok(outputs.has(name), `${job} reads ${name}`);
  for (const name of IMAGES) {
    const key = name.replaceAll('-', '_');
    for (const output of [`${key}_digest`, `${key}_sbom`, `previous_safe_${key}`])
      assert.ok(outputs.has(output), output);
  }
});

test('no workflow artifact is uploaded, no per-node SSM invocation is read and dispatch inputs reach shells only through env', () => {
  assert.doesNotMatch(workflow, /upload-artifact|list-command-invocations|get-command-invocation/u);
  for (const { body } of Object.values(JOBS).flatMap((job) => steps(job))) {
    if (!/run: /u.test(body)) continue;
    const script = body.slice(body.indexOf('run: '));
    assert.doesNotMatch(script, /\$\{\{\s*inputs\./u);
  }
});

test('tag and record follow api-cd: after a successful deploy, skip what a re-run made, and only a scanned record becomes a Release', () => {
  assert.equal(/^ {4}if: (.+)$/mu.exec(JOBS.tag)[1], /^ {4}if: (.+)$/mu.exec(API_JOBS.tag)[1]);
  assert.equal(
    /^ {4}if: (.+)$/mu.exec(JOBS.record)[1],
    /^ {4}if: (.+)$/mu.exec(API_JOBS.record)[1],
  );
  const record = runScript(
    step('record', 'Create the deploy tag and Release with the stage record').body,
  );
  const scan = record.indexOf('public-record-scan.mjs');
  assert.ok(
    scan > record.indexOf('release-record.mjs record') &&
      scan < record.indexOf('gh release create'),
  );
  assert.match(
    record,
    /gh release create "\$GIT_TAG" --repo "\$GITHUB_REPOSITORY" --target "\$GITHUB_SHA" \\$/mu,
  );
  assert.deepEqual(
    pairs(stepEnv(step('tag', 'Add the deploy tag to the digests').body).DIGESTS),
    IMAGES.map((name) => [
      name,
      `\${{ needs.deploy.outputs.${name.replaceAll('-', '_')}_digest }}`,
    ]),
  );
});

// 배포 입력: 네 image의 Dockerfile·COPY 원본(ingress·관측 설정은 build context 전체)·.dockerignore, deploy document의 원본·
// 생성본(compose·lib·secret 묶음 script·contract), bootstrap·owner-recovery document의 원본·생성본, 이 workflow와 그것이
// 부르는 CD composite action. filter는 그 밖의 tracked 파일을 걸지 않는다(document 생성기·test는 걸지 않음).
const tracked = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
  cwd: repoRoot,
  encoding: 'utf8',
})
  .split('\n')
  .filter(Boolean);
const expand = (sources) =>
  sources
    .map((source) => source.replace(/\/$/u, ''))
    .flatMap((source) =>
      tracked.filter(
        (path) => path === source || path.startsWith(`${source}/`) || pathMatches(path, source),
      ),
    );
const INPUTS = new Set([
  ...expand([
    ...copySources(repoRoot, 'apps/backoffice-api/docker/Dockerfile', ''),
    ...copySources(repoRoot, 'apps/backoffice-web/docker/Dockerfile', ''),
    'infra/backoffice-host/ingress',
    'infra/backoffice-host/alloy',
  ]),
  'apps/backoffice-api/docker/Dockerfile',
  'apps/backoffice-web/docker/Dockerfile',
  '.dockerignore',
  DEPLOY_SCRIPT_PATH,
  BOOTSTRAP_SCRIPT_PATH,
  OWNER_RECOVERY_SCRIPT_PATH,
  LIB_PATH,
  COMPOSE_PATH,
  ALLOY_CONFIG_PATH,
  SECRET_BUNDLE_PATH,
  SECRET_CONTRACT_PATH,
  DEPLOY_DOCUMENT_PATH,
  BOOTSTRAP_DOCUMENT_PATH,
  OWNER_RECOVERY_DOCUMENT_PATH,
  '.github/workflows/backoffice-cd.yml',
  DEPLOY_WORKFLOW,
  ...expand(localActions(read('.github/workflows/backoffice-cd.yml'))),
]);
// 서비스별 배포 입력 경로 목록의 백오피스 몫(상위 배포 workflow가 main push를 받는 합집합의 일부).
const FILTER = SERVICES.backoffice.paths;

test('every backoffice deploy input triggers backoffice-cd and the filter takes nothing else', () => {
  for (const path of INPUTS) assert.ok(tracked.includes(path), `${path} is tracked`);
  const wrong = tracked
    .filter((path) => triggers(path, FILTER) !== INPUTS.has(path))
    // backoffice-web·backoffice-api 디렉터리 전체가 COPY 원본이고, packages/database·eslint-config도 전체다.
    .map((path) => `${path}: triggers ${triggers(path, FILTER)}, deploys ${INPUTS.has(path)}`);
  assert.deepEqual(wrong, []);
  for (const [path, expected] of [
    ['apps/backoffice-api/src/main.ts', true],
    ['packages/database/prisma/schema.prisma', true],
    ['packages/legal/util/src/timeline.ts', true],
    ['apps/api/docker/rds-ca-bundle.sha256', true],
    [SECRET_BUNDLE_PATH, true],
    ['infra/user-host/api/ssm/deploy-api.sh', false],
    ['apps/api/docker/Dockerfile', false],
    ['apps/api/src/main.ts', false],
    ['infra/backoffice-host/scripts/ssm-document.mjs', false],
    ['infra/observability/prometheus/rules/backoffice-alerts.yml', false],
  ]) {
    if (tracked.includes(path)) assert.equal(triggers(path, FILTER), expected, path);
  }
  for (const filter of FILTER)
    assert.ok(
      tracked.some((path) => triggers(path, [filter])),
      `${filter} matches a tracked deploy input`,
    );
});

test('the newer-change check compares the same paths as the backoffice-cd trigger', () => {
  assert.match(
    read('infra/user-host/scripts/deploy-inputs-current.sh'),
    /release\/scripts\/deploy-plan\.mjs" paths "\$\{3:-web\}"/u,
  );
  assert.deepEqual(
    [...pathspecs('backoffice')].sort(),
    FILTER.map((path) => path.replace(/\/\*\*$/u, '')).sort(),
  );
});
