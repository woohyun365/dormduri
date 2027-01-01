// api-cd.yml의 결정적 검사(production-api-baseline D-AB12, web-cd와 같은 신뢰 구조). 실제 AWS·GitHub 동작은 API 단계 배포
// 첫 실행이 확인하고, 여기서는 workflow 글이 신뢰 경계를 지키는지 본다: job별 권한과 environment, web-cd와 같은 직렬화,
// attestation 이름·조건·순서, provenance 검증 조건과 순서, mask 순서, role secret 위치와 IAM trust 대조, artifact upload은
// build job의 source map 하나뿐, node별 SSM 조회 없음, 단계 기록 helper의 API stage 호출, 배포 입력 경로 목록과 배포 입력(배포 입력 파일마다 그 입력을
// 배포하는 서비스만 걸림). 경로 목록의 원본은 배포 계획(infra/release/scripts/deploy-plan.mjs)이고 상위 배포 workflow가 그
// 합집합으로 main push를 받는다.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'vitest';
import { fileURLToPath } from 'node:url';

import { DEPLOY_WORKFLOW, pathspecs, SERVICES } from '../../release/scripts/deploy-plan.mjs';
import {
  buildImages,
  copySources,
  evaluate,
  jobs,
  localActions,
  pairs,
  permissions,
  readWorkflow,
  runScript,
  stepEnv,
  stepIndex,
  pathMatches,
  steps,
  triggers,
} from './cd-workflow-text.mjs';
import { STAGES } from '../../release/scripts/release-record.mjs';
import {
  API_COMPOSE_PATH,
  API_DOCUMENT_NAME,
  API_DOCUMENT_PATH,
  API_ROLLOUT_PATH,
  API_SCRIPT_PATH,
  COMPOSE_PATH,
  DOCUMENT_PATH,
  LIB_PATH,
  ROLLOUT_PATH,
  SCRIPT_PATH,
  SECRET_BUNDLE_PATH,
  SECRET_CONTRACT_PATH,
  SYNTHETIC_ACCOUNT_DOCUMENT_PATH,
  SYNTHETIC_ACCOUNT_SCRIPT_PATH,
} from './ssm-document.mjs';

const repoRoot = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const read = (path) => readFileSync(resolve(repoRoot, path), 'utf8');
// composite action(.github/actions/cd-*)까지 펼친 글이다(cd-workflow-text.mjs readWorkflow).
const workflow = readWorkflow(repoRoot, '.github/workflows/api-cd.yml');
const webWorkflow = readWorkflow(repoRoot, '.github/workflows/web-cd.yml');
const JOBS = jobs(workflow);
const WEB_JOBS = jobs(webWorkflow);
const IMAGES = STAGES.api.images;

test('only the designated jobs hold write scopes, only deploy references the production-api environment and only the upload job the Sentry upload environment', () => {
  assert.match(workflow, /^permissions:\n {2}contents: read\n\n/mu);
  assert.deepEqual(Object.keys(JOBS), ['build', 'upload-source-maps', 'deploy', 'tag', 'record']);
  for (const name of Object.keys(JOBS))
    assert.deepEqual(permissions(JOBS[name]), permissions(WEB_JOBS[name]), name);
  assert.deepEqual(permissions(JOBS.deploy), {
    contents: 'read',
    'id-token': 'write',
    attestations: 'write',
  });
  assert.match(JOBS.deploy, /^ {4}environment: production-api$/mu);
  assert.match(JOBS['upload-source-maps'], /^ {4}environment: sentry-upload$/mu);
  for (const name of ['build', 'tag', 'record'])
    assert.doesNotMatch(JOBS[name], /environment:/u, name);
});

// 권한 비교가 YAML에서 같은 값(따옴표, 줄 끝 주석)을 놓치지 않는다. 놓치면 위 비교가 추가된 write를 보지 못한다.
test('the permissions reader keeps quoted values and lines with a trailing comment', () => {
  const job = [
    '    permissions:',
    '      contents: read',
    "      id-token: 'write'",
    '      packages: write # ghcr',
    '    steps:',
    '',
  ].join('\n');
  assert.deepEqual(permissions(job), { contents: 'read', 'id-token': 'write', packages: 'write' });
});

// 직접 dispatch 실행은 workflow 단위로 user host group에 줄 선다. 상위 배포 workflow가 부를 때는 부르는 job이 같은 host group을
// 잡으므로(deploy-workflow-contract.test.mjs) 이 실행만의 group이다. 두 진입점 모두 실행 전체가 한 host group에 묶인다.
const DIRECT = {
  github: { event_name: 'workflow_dispatch', run_id: '9' },
  inputs: { action: 'rollback' },
};
const CALLED = {
  github: { event_name: 'push', run_id: '9' },
  inputs: { build: true, force: false },
};
test('api-cd and web-cd share one workflow-level concurrency group that never cancels a running deploy', () => {
  const group = (source) =>
    /^concurrency:\n {2}group: (.+)\n {2}cancel-in-progress: false\n(?! )/mu.exec(source)?.[1];
  assert.equal(evaluate(group(workflow), DIRECT), 'user-host-production');
  assert.equal(
    evaluate(group(webWorkflow), DIRECT),
    'user-host-production',
    'the two CD workflows queue in one group',
  );
  assert.notEqual(evaluate(group(workflow), CALLED), 'user-host-production');
  assert.notEqual(evaluate(group(webWorkflow), CALLED), 'user-host-production');
  assert.doesNotMatch(Object.values(JOBS).join('\n'), /concurrency:/u);
  assert.doesNotMatch(workflow, /^ {2}queue:/mu, 'the default single pending run, as in web-cd');
});

test('the API roles are their own secrets and their trust templates name this workflow and environment', () => {
  const roles = (job) =>
    [...job.matchAll(/role-to-assume: \$\{\{ secrets\.([A-Z_]+) \}\}/gu)].map((m) => m[1]);
  assert.deepEqual(roles(JOBS.build), ['AWS_API_PUBLISH_ROLE_ARN']);
  assert.deepEqual(roles(JOBS.tag), ['AWS_API_PUBLISH_ROLE_ARN']);
  assert.deepEqual(roles(JOBS.deploy), ['AWS_API_DEPLOY_ROLE_ARN']);
  assert.deepEqual(roles(JOBS.record), []);
  assert.equal((workflow.match(/role-to-assume:/gu) ?? []).length, 3);
  assert.doesNotMatch(workflow, /arn:aws|AWS_PUBLISH_ROLE_ARN|AWS_DEPLOY_ROLE_ARN/u);
  const sub = (name) =>
    JSON.parse(read(`infra/aws/iam/${name}.trust.json`)).Statement[0].Condition.StringEquals[
      'token.actions.githubusercontent.com:sub'
    ];
  assert.match(
    sub('api-deploy-role'),
    /:environment:production-api:job_workflow_ref:[^:]+\/\.github\/workflows\/api-cd\.yml@refs\/heads\/main$/u,
  );
  assert.match(
    sub('api-publish-role'),
    /:ref:refs\/heads\/main:job_workflow_ref:[^:]+\/\.github\/workflows\/api-cd\.yml@refs\/heads\/main$/u,
  );
  const deploy = JSON.parse(read('infra/aws/iam/api-deploy-role.permissions.json'));
  const resources = deploy.Statement.flatMap((statement) => [statement.Resource].flat());
  assert.ok(resources.some((resource) => resource.endsWith(`:document/${API_DOCUMENT_NAME}`)));
  for (const name of IMAGES)
    assert.ok(
      resources.some((resource) => resource.endsWith(`:repository/dormduri/${name}`)),
      name,
    );
});

test('every assumed role ID is masked by the web-cd mask script before the action prints it', () => {
  const webMaskStep = steps(WEB_JOBS.build).find(
    ({ name }) => name === 'Mask the account part of the role ID',
  );
  assert.ok(webMaskStep, 'web-cd build masks the role ID before it assumes the role');
  const webMask = runScript(webMaskStep.body);
  let count = 0;
  for (const [name, job] of Object.entries(JOBS)) {
    const list = steps(job);
    list.forEach((step, position) => {
      if (!/configure-aws-credentials@/u.test(step.body)) return;
      assert.match(step.body, /mask-aws-account-id: true/u, `${name}: ${step.name}`);
      const secret = /role-to-assume: \$\{\{ secrets\.([A-Z_]+) \}\}/u.exec(step.body)[1];
      const mask = list[position - 1];
      assert.equal(mask?.name, 'Mask the account part of the role ID', `${name}: ${step.name}`);
      assert.ok(mask.body.includes(`ROLE_ARN: \${{ secrets.${secret} }}`), name);
      assert.equal(runScript(mask.body), webMask, `${name}: the script web-cd-contract tests`);
      count += 1;
    });
    const login = stepIndex(list, /amazon-ecr-login@/u);
    if (login < 0) continue;
    assert.match(list[login].body, /mask-password: 'true'/u, name);
    const mask = list[login - 1];
    assert.equal(mask.name, 'Mask the registry host', `${name}: the mask step precedes the login`);
    assert.match(
      mask.body,
      /echo "::add-mask::\$account\.dkr\.ecr\.\$AWS_REGION\.amazonaws\.com"/u,
    );
    assert.doesNotMatch(mask.body, /env:/u, `${name}: an env value would print in the step header`);
    list.forEach((step, position) => {
      if (/steps\.ecr\.outputs\.registry/u.test(step.body))
        assert.ok(position > login, `${name}: ${step.name} reads the registry after the login`);
    });
  }
  assert.equal(count, 3);
  assert.doesNotMatch(workflow, /\$\{\{\s*vars\./u, 'a variable value prints in the step header');
  // role ARN 둘 밖의 secret은 upload job의 업로드 step만 읽는 Sentry 업로드 secret(Phase D8)과 deploy job 외부 smoke의 Auth 단계만
  // 읽는 Auth 합성 계정 secret(auth e2e verification D-AEV3)이다. API DSN은 workflow에 없다.
  assert.doesNotMatch(
    workflow,
    /secrets\.(?!AWS_API_(?:PUBLISH|DEPLOY)_ROLE_ARN\b|SENTRY_(?:AUTH_TOKEN|ORG|API_PROJECT)\b|DORMDURI_AUTH_SMOKE_API_(?:EMAIL|PASSWORD)\b)/u,
  );
  for (const [name, job] of Object.entries(JOBS))
    for (const step of steps(job)) {
      assert.equal(
        /secrets\.SENTRY_/u.test(step.body),
        name === 'upload-source-maps' && step.name === 'Upload the source maps to Sentry',
        `${name}: ${step.name}`,
      );
      assert.equal(
        /secrets\.DORMDURI_AUTH_SMOKE_/u.test(step.body),
        name === 'deploy' && step.name === 'Smoke the Auth flow with the synthetic account',
        `${name}: ${step.name}`,
      );
    }
  assert.doesNotMatch(workflow, /SENTRY_DSN/u);
});

// image마다 build 명령(Dockerfile·target·build context)과 OCI layout 이름. 관측 설정 image는 FROM scratch 한 stage다(D-AB14).
const BUILDS = [
  { name: 'api', file: 'apps/api/docker/Dockerfile', target: 'runtime', context: '.' },
  { name: 'api-migrate', file: 'apps/api/docker/Dockerfile', target: 'migrate', context: '.' },
  {
    name: 'observability-config',
    file: 'infra/observability/Dockerfile',
    target: undefined,
    context: 'infra/observability',
  },
];
// composite action에 넘긴 `<image>=<digest 식>` 쌍(image 순서는 배포 기록 순서). `source`는 식의 접두어, `suffix`는 꼬리.
const bundlePairs = (source, suffix = '_digest') =>
  IMAGES.map((name) => [name, `\${{ ${source}${name.replaceAll('-', '_')}${suffix} }}`]);
const bundleValues = (source, suffix = '_digest') =>
  bundlePairs(source, suffix)
    .map(([, value]) => value)
    .join(' ');

test('the build job builds the API bundle images with a pinned SBOM generator and scans them before push', () => {
  assert.deepEqual(
    BUILDS.map(({ name }) => name),
    [...IMAGES],
  );
  const list = steps(JOBS.build);
  const build = list[stepIndex(list, /docker buildx build/u)].body;
  // cd-oci-build는 `images` 줄마다 같은 build 명령 하나를 돈다(줄: 이름, build context, Dockerfile·target).
  const env = stepEnv(build);
  assert.equal(env.BUILDER, 'api-cd');
  assert.deepEqual(
    buildImages(env.IMAGES).map(({ name, file, target, context }) => [file, target, name, context]),
    BUILDS.map(({ name, file, target, context }) => [file, target, name, context]),
  );
  const commands = runScript(build).split('docker buildx build').slice(1);
  assert.equal(commands.length, 1);
  assert.match(runScript(build), /^while read -r name context flags; do$/mu);
  assert.match(runScript(build), /^done <<<"\$IMAGES"$/mu);
  for (const command of commands) {
    for (const flag of [
      '--builder "$BUILDER"',
      '--platform linux/amd64',
      '--attest "type=sbom,generator=$SBOM_SCANNER_IMAGE"',
      '--provenance=false',
      '--output "type=oci,dest=$RUNNER_TEMP/$name.oci,tar=false" "$context"',
    ])
      assert.ok(command.includes(flag), flag);
  }
  assert.match(read('infra/observability/Dockerfile'), /^FROM scratch$/mu);
  assert.equal(
    (read('infra/observability/Dockerfile').match(/^FROM /gmu) ?? []).length,
    1,
    'the config image carries files only',
  );
  assert.match(build, /--driver-opt "image=\$BUILDKIT_IMAGE"/u);
  assert.doesNotMatch(build, /--sbom=|secret/u);
  // build 인자는 API image의 오류 event release(commit SHA) 하나다(D-PO6). 배포 판정의 API manifest는 packages 종류라 그 값이
  // 판정에 들지 않는다.
  assert.deepEqual(
    buildImages(env.IMAGES).map(({ name, buildArgs }) => [name, buildArgs.length]),
    [
      ['api', 1],
      ['api-migrate', 0],
      ['observability-config', 0],
    ],
  );
  assert.ok(
    env.IMAGES.split('\n').includes(
      'api . --file apps/api/docker/Dockerfile --target runtime --build-arg SENTRY_RELEASE=${{ github.sha }}',
    ),
  );
  assert.equal(SERVICES.api.manifests.api.kind, 'packages');
  assert.match(
    read('apps/api/docker/Dockerfile'),
    /^ARG SENTRY_RELEASE=development\nENV SENTRY_RELEASE=\$\{SENTRY_RELEASE\}$/mu,
  );
  const scan = stepIndex(list, /image-secret-scan\.mjs/u);
  assert.deepEqual(
    buildImages(stepEnv(list[scan].body).IMAGES).map(({ name }) => name),
    [...IMAGES],
    'every pushed layout is scanned',
  );
  assert.match(runScript(list[scan].body), /layouts\+=\("\$RUNNER_TEMP\/\$name\.oci"\)/u);
  assert.match(runScript(list[scan].body), /image-secret-scan\.mjs "\$\{layouts\[@\]\}"$/mu);
  const push = stepIndex(list, /skopeo copy/u);
  const assume = stepIndex(list, /configure-aws-credentials@/u);
  assert.ok(stepIndex(list, /docker buildx build/u) < scan && scan < assume && assume < push);
  assert.equal(stepEnv(list[push].body).IMAGES, IMAGES.join(' '));
  assert.match(list[push].body, /for name in "\$\{names\[@\]\}"; do/u);
  assert.match(list[push].body, /echo "\$\{name\/\/-\/_\}_digest=\$digest" >> "\$GITHUB_OUTPUT"/u);
  for (const name of IMAGES) {
    const key = `${name.replaceAll('-', '_')}_digest`;
    assert.ok(
      JOBS.build.includes(`      ${key}: \${{ steps.push.outputs.${key} }}\n`),
      `build output ${key}`,
    );
  }
});

// 생성 client는 Git 밖이고 TypedSQL 생성은 migration을 적용한 PostgreSQL이 필요하다(packages/database/README.md). build job은
// 일회용 DB service를 두고, 의존성 설치·migrate·generate를 container에서 한 뒤 image를 build한다(#934). 그 container는 runner
// 환경변수(OIDC 요청 token 포함)를 받지 않고, workspace가 아닌 설치 입력 사본만 받아 뒤 step이 runner에서 실행하는 파일을 고칠
// 수 없다. 생성본은 사본 안의 일반 파일·디렉터리일 때만 workspace로 복사한다. 아래 검사는 허용 목록이고, 음성 대조가 그 검사가
// 막아야 할 변형을 실제로 막는지 본다.
const GENERATE_STEP = 'Generate the Prisma client and TypedSQL in an isolated container';
const THROWAWAY_DB_URL =
  'postgresql://dormduri_dev:dormduri_dev_password@127.0.0.1:5432/dormduri?schema=public';
const GENERATE_LINES = {
  pinGuard:
    /^\[\[ \$node_image =~ \^node:\[\^@\[:space:\]\]\+@sha256:\[0-9a-f\]\{64\}\$ \]\] \|\| \{ .+ exit 1; \}$/u,
  work: 'work="$RUNNER_TEMP/prisma-generate"',
  mkdir: 'mkdir "$work"',
  copy: 'tar -cf - package.json pnpm-lock.yaml pnpm-workspace.yaml packages/database packages/tsconfig | tar -xf - -C "$work"',
  container: [
    'docker',
    'run',
    '--rm',
    '--network',
    'host',
    '--volume',
    '"$work:/workspace"',
    '--workdir',
    '/workspace',
    '--env',
    `DATABASE_URL=${THROWAWAY_DB_URL}`,
    '--env',
    `DIRECT_URL=${THROWAWAY_DB_URL}`,
    '"$node_image"',
    'sh',
    '-euc',
  ],
  inContainer: [
    'npm install --global --no-audit --no-fund "$(node -p "require(\\"./package.json\\").packageManager")"',
    'pnpm install --frozen-lockfile --filter @repo/database',
    'pnpm --dir packages/database exec prisma migrate deploy --schema prisma/schema.prisma',
    'pnpm --dir packages/database prisma:generate',
  ],
  afterContainer: [
    /^generated=packages\/database\/src\/generated\/prisma$/u,
    /^\[ "\$\(cd "\$work\/\$generated" && pwd -P\)" = "\$\(cd "\$work" && pwd -P\)\/\$generated" \] \|\| \{ .+ exit 1; \}$/u,
    /^\[ -z "\$\(find "\$work\/\$generated" ! -type f ! -type d -print -quit\)" \] \|\| \{ .+ exit 1; \}$/u,
    /^mkdir -p packages\/database\/src\/generated$/u,
    /^cp -R "\$work\/\$generated" packages\/database\/src\/generated\/$/u,
    /^test -f packages\/database\/src\/generated\/prisma\/client\.ts$/u,
    /^test -f packages\/database\/src\/generated\/prisma\/sql\.ts$/u,
  ],
};

// build job 글 → 생성 step의 위반 목록(빈 배열이면 통과).
function generateStepProblems(job) {
  const problems = [];
  const list = steps(job);
  const position = list.findIndex(({ name }) => name === GENERATE_STEP);
  if (position < 0) return [`no "${GENERATE_STEP}" step`];
  if (!(position < stepIndex(list, /docker buildx build/u)))
    problems.push('generate step is not before the image build');
  if (/^ {8}env:/mu.test(list[position].body)) problems.push('generate step has a step env');
  // 주석 줄은 다음 step 설명이 앞 step 본문에 붙은 것이라 뺀다.
  for (const [index, step] of list.entries()) {
    const code = step.body
      .split('\n')
      .filter((line) => !/^\s*#/u.test(line))
      .join('\n');
    if (index !== position && /\b(?:pnpm|npx|npm)\s|node_modules/u.test(code))
      problems.push(`${step.name} runs package code on the runner`);
  }

  const lines = runScript(list[position].body)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const take = () => lines.shift() ?? '';
  const nodeImage = take();
  if (!nodeImage.startsWith('node_image=')) problems.push('first line does not set node_image');
  else {
    const value = execFileSync('bash', ['-c', `${nodeImage}\nprintf %s "$node_image"`], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    const expected = /^ARG NODE_IMAGE=(\S+)$/mu.exec(read('apps/api/docker/Dockerfile'))?.[1];
    if (!expected || value !== expected)
      problems.push('node_image is not the API Dockerfile NODE_IMAGE');
  }
  if (!GENERATE_LINES.pinGuard.test(take())) problems.push('no NODE_IMAGE pin guard');
  for (const key of ['work', 'mkdir', 'copy'])
    if (take() !== GENERATE_LINES[key]) problems.push(`${key} line differs`);

  const command = [];
  while (lines.length && !command.join(' ').includes("sh -euc '"))
    command.push(take().replace(/ \\$/u, ''));
  const tokens = command.join(' ').split(/\s+/u);
  const quote = tokens.pop();
  if (quote !== "'" || JSON.stringify(tokens) !== JSON.stringify(GENERATE_LINES.container))
    problems.push(`container command differs: ${tokens.join(' ')}`);
  const inside = [];
  while (lines.length && !inside.at(-1)?.endsWith("'")) inside.push(take());
  if (inside.length) inside[inside.length - 1] = inside.at(-1).slice(0, -1);
  if (JSON.stringify(inside) !== JSON.stringify(GENERATE_LINES.inContainer))
    problems.push(`container commands differ: ${inside.join(' | ')}`);
  for (const pattern of GENERATE_LINES.afterContainer)
    if (!pattern.test(take())) problems.push(`after-container line differs from ${pattern}`);
  if (lines.length) problems.push(`unexpected lines: ${lines.join(' | ')}`);
  return problems;
}

test('the build job generates the Prisma client and TypedSQL in an isolated container before the image build', async () => {
  const serviceImage = (source) =>
    /^ {4}services:\n {6}postgres:\n {8}image: (\S+)\n/mu.exec(source)?.[1];
  assert.ok(serviceImage(JOBS.build), 'the build job has a throwaway postgres service');
  assert.equal(
    serviceImage(JOBS.build),
    serviceImage(jobs(read('.github/workflows/ci.yml')).db),
    'the CI database pin',
  );
  assert.ok(
    JOBS.build.includes(`          POSTGRES_PASSWORD: dormduri_dev_password\n`),
    'the container URLs use the service credentials',
  );
  const { loadImageInventory, resolveImageReference } =
    await import('../../tooling/scripts/artifacts/image-inventory.mjs');
  const pin = loadImageInventory(repoRoot).images.find(({ name }) => name === 'api-cd-postgres');
  assert.equal(pin?.ownerPath, '.github/workflows/api-cd.yml');
  assert.equal(resolveImageReference(repoRoot, pin), serviceImage(JOBS.build));
  const problems = generateStepProblems(JOBS.build);
  assert.deepEqual(problems, [], `the generate step matches the allowlist: ${problems.join('; ')}`);
});

test('the generate step check rejects variants that reach the runner or skip a guard', () => {
  const swap = (from, to) => {
    assert.equal(JOBS.build.split(from).length, 2, `fixture anchor: ${from}`);
    return JOBS.build.replace(from, to);
  };
  const image = `            "$node_image" sh -euc '`;
  const variants = {
    'name-only env': swap(image, `            --env ACTIONS_ID_TOKEN_REQUEST_TOKEN \\\n${image}`),
    '--env= form': swap(image, `            --env=ACTIONS_ID_TOKEN_REQUEST_URL \\\n${image}`),
    '-e form': swap(image, `            -e ACTIONS_ID_TOKEN_REQUEST_TOKEN \\\n${image}`),
    'env file': swap(image, `            --env-file "$GITHUB_ENV" \\\n${image}`),
    'pid host': swap(
      'docker run --rm --network host ',
      'docker run --rm --pid host --network host ',
    ),
    'quoted runner temp volume': swap(
      '--volume "$work:/workspace"',
      '--volume "$work:/workspace" --volume "$RUNNER_TEMP:/x"',
    ),
    '-v mount': swap('--volume "$work:/workspace"', '--volume "$work:/workspace" -v /:/host'),
    '--mount': swap(
      '--volume "$work:/workspace"',
      '--volume "$work:/workspace" --mount type=bind,src=/,dst=/host',
    ),
    'docker socket': swap(
      '--volume "$work:/workspace"',
      '--volume "$work:/workspace" --volume /var/run/docker.sock:/var/run/docker.sock',
    ),
    'workspace mount': swap(
      '--volume "$work:/workspace"',
      '--volume "$GITHUB_WORKSPACE:/workspace"',
    ),
    privileged: swap('docker run --rm ', 'docker run --rm --privileged '),
    'other image': swap(image, `            node:26 sh -euc '`),
    'whole workspace copied': swap(
      'packages/database packages/tsconfig |',
      'packages/database packages/tsconfig . |',
    ),
    'extra container command': swap(
      "              pnpm --dir packages/database prisma:generate'",
      "              pnpm --dir packages/database prisma:generate\n              cp -R /workspace /tmp/x'",
    ),
    'no sql.ts check': swap(
      '\n          test -f packages/database/src/generated/prisma/sql.ts',
      '',
    ),
    'no file type guard': swap(/\n {10}\[ -z "\$\(find .*\n/u.exec(JOBS.build)[0], '\n'),
    'node_image from elsewhere': swap(
      "node_image=$(sed -n 's/^ARG NODE_IMAGE=//p' apps/api/docker/Dockerfile)",
      'node_image=node:26@sha256:' + '0'.repeat(64),
    ),
    'step env': swap(
      `      - name: ${GENERATE_STEP}\n`,
      `      - name: ${GENERATE_STEP}\n        env:\n          TOKEN: \${{ secrets.AWS_API_PUBLISH_ROLE_ARN }}\n`,
    ),
    'package code on the runner': swap(
      '      - name: Scan the image filesystems before push\n',
      '      - name: Prepare\n        run: pnpm install --frozen-lockfile\n\n      - name: Scan the image filesystems before push\n',
    ),
  };
  for (const [name, job] of Object.entries(variants))
    assert.notDeepEqual(generateStepProblems(job), [], `${name} is rejected`);
});

test('the build tools are the inventory pins web-cd uses', async () => {
  const { loadImageInventory, resolveImageReference } =
    await import('../../tooling/scripts/artifacts/image-inventory.mjs');
  const inventory = loadImageInventory(repoRoot);
  for (const [name, variable] of [
    ['api-cd-buildkit', 'BUILDKIT_IMAGE'],
    ['api-cd-sbom-scanner', 'SBOM_SCANNER_IMAGE'],
  ]) {
    const image = inventory.images.find((candidate) => candidate.name === name);
    assert.ok(image, name);
    assert.equal(image.ownerPath, '.github/workflows/api-cd.yml');
    const value = (source) => new RegExp(`^ {2}${variable}: (\\S+)$`, 'mu').exec(source)?.[1];
    assert.equal(value(workflow), resolveImageReference(repoRoot, image));
    assert.equal(value(workflow), value(webWorkflow), `${variable} is the web-cd pin`);
  }
});

test('attestations are made only on the build path, after approval, with literal subject names and the build digests', () => {
  const attests = steps(JOBS.deploy).filter(({ body }) => /actions\/attest@/u.test(body));
  assert.deepEqual(
    attests.map(({ body }) => [
      /subject-name: (\S+)/u.exec(body)?.[1],
      /subject-digest: (.+)/u.exec(body)?.[1].trim(),
      /if: (.+)/u.exec(body)?.[1].trim(),
    ]),
    IMAGES.map((name) => [
      `dormduri/${name}`,
      `\${{ needs.build.outputs.${name.replaceAll('-', '_')}_digest }}`,
      '${{ inputs.build }}',
    ]),
  );
  for (const { body } of attests) assert.match(body, /push-to-registry: false/u);
  for (const name of ['build', 'tag', 'record'])
    assert.doesNotMatch(JOBS[name], /actions\/attest@/u, name);
});

test('every run step uses bash with pipefail and only main runs reach the environment job', () => {
  assert.match(workflow, /^defaults:\n {2}run:\n {4}shell: bash$/mu);
  assert.doesNotMatch(workflow, /^ +shell: (?!bash$)/mu);
  assert.match(JOBS.deploy, /^ {4}if: \$\{\{ [^\n]*github\.ref == 'refs\/heads\/main'/mu);
  assert.match(JOBS.build, /^ {4}if: \$\{\{ inputs\.build \}\}$/mu);
  // build 경로는 상위 배포 workflow(main push·main dispatch)만 부른다. 이 workflow는 push를 직접 받지 않는다.
  assert.match(workflow, /^ {2}workflow_call:\n {4}inputs:\n {6}build:\n/mu);
  assert.doesNotMatch(workflow, /^ {2}push:/mu);
});

test('provenance, SBOM, deploy records and the document hash are checked before the host gets anything', () => {
  const list = steps(JOBS.deploy);
  const verify = stepIndex(list, /gh attestation verify/u);
  const send = stepIndex(list, /ssm-send\.sh "\$ACTION"/u);
  const lastAttest = list.map(({ body }) => /actions\/attest@/u.test(body)).lastIndexOf(true);
  assert.ok(verify > lastAttest && verify < send, 'attest → verify → send');
  const body = list[verify].body;
  const env = stepEnv(body);
  assert.match(
    body,
    /--signer-workflow "\$GITHUB_REPOSITORY\/\.github\/workflows\/\$SIGNER_WORKFLOW"/u,
  );
  assert.equal(env.SIGNER_WORKFLOW, 'api-cd.yml');
  assert.match(body, /--source-ref refs\/heads\/main/u);
  assert.match(body, /--deny-self-hosted-runners/u);
  assert.match(body, /--source-digest "\$GITHUB_SHA"/u, 'a push run deploys only its own commit');
  assert.deepEqual(pairs(env.DIGESTS), bundlePairs('steps.request.outputs.'));
  assert.match(body, /for pair in "\$\{pairs\[@\]\}"; do match\+=\("--\$pair"\); done/u);
  assert.match(
    body,
    /release-record\.mjs match --stage="\$STAGE" --source="\$source" "\$\{match\[@\]\}"/u,
  );
  assert.equal(env.STAGE, 'api');
  // 묶음의 첫 image(api)가 정한 source commit과 나머지 image가 같아야 하고, API 묶음은 dispatch에서도 예외가 없다.
  assert.match(body, /for name in "\$\{names\[@\]:1\}"; do\n[^\n]*\$RUNNER_TEMP\/\$name\.source/u);
  assert.equal(env.DISPATCH_MAY_DIFFER, '');
  for (const [label, pattern] of [
    ['the newer change check', /deploy-inputs-current\.sh "\$GITHUB_SHA" origin\/main api$/mu],
    ['the SBOM check', /release-record\.mjs check-sbom/u],
    ['the deploy record plan', /release-record\.mjs plan --stage=api /u],
    ['the document hash check', /describe-document --name "\$DEPLOY_DOCUMENT"/u],
  ]) {
    const position = stepIndex(list, pattern);
    assert.ok(position >= 0 && position < send, `${label} runs before sending`);
  }
  const hash = list[stepIndex(list, /describe-document/u)].body;
  assert.ok(hash.includes('sha256sum "$DOCUMENT_PATH" '));
  assert.equal(stepEnv(hash).DOCUMENT_PATH, API_DOCUMENT_PATH, 'the API document generated file');
  assert.match(workflow, new RegExp(`^ {2}DEPLOY_DOCUMENT: ${API_DOCUMENT_NAME}$`, 'mu'));
});

test('every record helper call names the API stage and every deploy output it reads exists', () => {
  // composite action 안 호출은 `--stage="$STAGE"`이고 그 step env의 STAGE가 단계다.
  const calls = Object.values(JOBS)
    .flatMap(steps)
    .flatMap(({ body }) =>
      [...body.matchAll(/release-record\.mjs (\S+)([^\n]*)/gu)].map(([, command, rest]) => [
        command,
        rest.replace(/^ --stage="\$STAGE" /u, ` --stage=${stepEnv(body).STAGE} `),
      ]),
    );
  assert.ok(calls.length >= 5);
  for (const [command, rest] of calls) {
    // 같은 run 확인은 Release 본문의 run URL 줄만 본다(단계와 무관).
    if (['attestation-manifest', 'check-sbom', 'same-run'].includes(command)) continue;
    assert.match(rest, /^ --stage=api /u, command);
  }
  const outputs = (job) =>
    new Set(
      [
        .../^ {4}outputs:\n((?: {6}[a-z_]+: .+\n)+)/mu.exec(job)[1].matchAll(/^ {6}([a-z_]+):/gmu),
      ].map((match) => match[1]),
    );
  const deploy = outputs(JOBS.deploy);
  for (const job of ['tag', 'record'])
    for (const [, name] of JOBS[job].matchAll(/needs\.deploy\.outputs\.([a-z_]+)/gu))
      assert.ok(deploy.has(name), `${job} reads deploy output ${name}`);
  const build = outputs(JOBS.build);
  for (const job of ['deploy', 'record'])
    for (const [, name] of JOBS[job].matchAll(/needs\.build\.outputs\.([a-z_]+)/gu))
      assert.ok(build.has(name), `${job} reads build output ${name}`);
  const ids = new Set([...JOBS.deploy.matchAll(/^ {8}id: ([a-z]+)$/gmu)].map((match) => match[1]));
  for (const [, id] of JOBS.deploy.matchAll(/steps\.([a-z]+)\.(?:outputs|outcome)/gu))
    assert.ok(ids.has(id), `step ${id} exists`);
  // release-record.mjs plan writes `<prefix>_<image with - as _>` lines.
  for (const prefix of ['previous_safe', 'rollback'])
    for (const name of IMAGES)
      assert.ok(
        JOBS.deploy.includes(`steps.plan.outputs.${prefix}_${name.replaceAll('-', '_')}`),
        `${prefix} ${name}`,
      );
});

test('the host command carries only the action and the API bundle digests under the document parameter names', () => {
  const document = JSON.parse(read(API_DOCUMENT_PATH));
  assert.deepEqual(Object.keys(document.parameters).sort(), [
    'action',
    'apiDigest',
    'apiMigrateDigest',
    'observabilityConfigDigest',
  ]);
  // ssm-send의 API document 분기가 보내는 이름이 document parameter와 같다(동작은 ssm-send.test.mjs가 본다).
  const sender = read('infra/user-host/scripts/ssm-send.sh');
  const branch =
    new RegExp(`^\\s*${API_DOCUMENT_NAME}\\)([\\s\\S]*?);;`, 'mu').exec(sender)?.[1] ?? '';
  const list = (name) =>
    new RegExp(`${name}=\\(([^)]*)\\)`, 'u').exec(branch)?.[1].trim().split(/\s+/u);
  assert.match(branch, /\bworkflow=api-cd\b/u);
  assert.deepEqual(list('images'), [...IMAGES]);
  assert.deepEqual(
    list('names'),
    Object.keys(document.parameters).filter((name) => name !== 'action'),
  );
  // cd-host-command·cd-smoke-recover는 digest 목록 env를 그 순서 그대로 document parameter 순서로 넘긴다.
  const sends = [...workflow.matchAll(/ssm-send\.sh ([^\s;]+) ([^\s;]+) ([^\s;]+)/gu)].map((m) =>
    m.slice(1),
  );
  assert.deepEqual(sends, [
    ['"$ACTION"', '"${digests[@]}"', '"$HASH"'],
    ['rollback', '"${previous[@]}"', '"$HASH"'],
    ['maintenance', '"${current[@]}"', '"$HASH"'],
  ]);
  assert.equal((workflow.match(/ssm-send\.sh /gu) ?? []).length, sends.length);
  const deploySteps = steps(JOBS.deploy);
  const send = deploySteps.find(({ body }) => /ssm-send\.sh "\$ACTION"/u.test(body));
  const recover = deploySteps.find(
    ({ name }) => name === 'Roll back after a failed external smoke',
  );
  assert.equal(stepEnv(send.body).DIGESTS, bundleValues('steps.request.outputs.'));
  assert.equal(stepEnv(recover.body).DIGESTS, bundleValues('steps.request.outputs.'));
  assert.equal(
    stepEnv(recover.body).ROLLBACK_DIGESTS,
    bundleValues('steps.plan.outputs.rollback_', ''),
  );
});

test('the only workflow artifact is the source maps of a deploy build, no per-node SSM invocation is read and dispatch inputs reach shells only through env', () => {
  assert.equal((workflow.match(/actions\/upload-artifact@/gu) ?? []).length, 1);
  const keep = steps(JOBS.build).find(({ body }) => /actions\/upload-artifact@/u.test(body));
  assert.ok(keep, 'the build job keeps the source maps');
  assert.match(
    keep.body,
    /^ {8}if: \$\{\{ steps\.source-maps\.outputs\.source_maps == 'true' \}\}$/mu,
  );
  assert.match(keep.body, /^ {10}name: api-source-maps$/mu);
  assert.match(keep.body, /^ {10}retention-days: 1$/mu);
  for (const [name, job] of Object.entries(JOBS))
    if (name !== 'upload-source-maps') assert.doesNotMatch(job, /download-artifact/u, name);
  assert.doesNotMatch(workflow, /list-command-invocations|get-command-invocation/u);
  for (const { name, body } of Object.values(JOBS).flatMap(steps)) {
    const run = /^ {8}run: ([\s\S]*)$/mu.exec(body)?.[1] ?? '';
    assert.doesNotMatch(run, /\$\{\{\s*(?:inputs|github\.event)\./u, name);
  }
  for (const name of IMAGES)
    assert.match(workflow, new RegExp(`^ {6}${name.replaceAll('-', '_')}_digest:\\n`, 'mu'));
});

test('the external smoke checks the public paths that stay the same with or without the API', () => {
  const smoke = steps(JOBS.deploy).find(
    ({ name }) => name === 'Smoke the public host from outside',
  );
  assert.match(smoke.body, /external-smoke\.mjs --mode="\$MODE" \|/u);
  assert.equal(stepEnv(smoke.body).MODE, 'serving');
  assert.doesNotMatch(JOBS.deploy, /--mode=maintenance|mode=maintenance|MODE: maintenance/u);
});

// recover step의 script를 가짜 ssm-send.sh 위에서 돌린다. codes는 동작별 exit code, 결과는 보낸 동작 순서·exit·요약.
function runRecover(script, { rollbackApi, codes }) {
  const root = mkdtempSync(join(tmpdir(), 'api-cd-recover-'));
  try {
    mkdirSync(join(root, 'infra/user-host/scripts'), { recursive: true });
    writeFileSync(
      join(root, 'infra/user-host/scripts/ssm-send.sh'),
      `echo "$1 $2 $3 $4 $5" >> "$CALLS"\ncase "$1" in rollback) exit ${codes.rollback ?? 0} ;; maintenance) exit ${codes.maintenance ?? 0} ;; esac\nexit 9\n`,
    );
    const env = {
      PATH: process.env.PATH,
      CALLS: join(root, 'calls'),
      GITHUB_STEP_SUMMARY: join(root, 'summary'),
      ROLLBACK_DIGESTS: rollbackApi
        ? `${rollbackApi} sha256:previous-migrate sha256:previous-config`
        : '',
      DIGESTS: 'sha256:new-api sha256:new-migrate sha256:new-config',
      HASH: 'document-hash',
    };
    const result = spawnSync('bash', ['-eo', 'pipefail', '-c', script], {
      cwd: root,
      env,
      encoding: 'utf8',
    });
    const readOr = (path) => {
      try {
        return readFileSync(path, 'utf8');
      } catch {
        return '';
      }
    };
    return {
      status: result.status,
      calls: readOr(env.CALLS).trim().split('\n').filter(Boolean),
      summary: readOr(env.GITHUB_STEP_SUMMARY),
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('a failed external smoke of a deploy rolls back to the previous API pair or takes the API down, then fails the job', () => {
  const list = steps(JOBS.deploy);
  const at = (name) => list.findIndex((step) => step.name === name);
  const smoke = list[at('Smoke the public host from outside')];
  const recover = list[at('Roll back after a failed external smoke')];
  const fail = list[at('Fail when the external smoke failed')];
  assert.ok(smoke && recover && fail);
  assert.match(smoke.body, /continue-on-error: true/u);
  assert.match(
    recover.body,
    /if: \$\{\{ steps\.smoke\.outcome == 'failure' && steps\.request\.outputs\.action == 'deploy' \}\}/u,
  );
  assert.match(fail.body, /if: \$\{\{ steps\.smoke\.outcome == 'failure' \}\}/u);
  assert.ok(
    at('Smoke the public host from outside') < at('Roll back after a failed external smoke'),
  );
  assert.ok(
    at('Roll back after a failed external smoke') < at('Fail when the external smoke failed'),
  );
  const last = list.at(-1);
  assert.match(last.body, /if: \$\{\{ failure\(\) \}\}/u);
  assert.match(last.body, /## API CD stopped/u);
  assert.match(last.body, /_prisma_migrations/u, 'a migrate failure may leave a partial migration');

  const script = runScript(recover.body);
  const rollback =
    'rollback sha256:previous-api sha256:previous-migrate sha256:previous-config document-hash';
  const maintenance =
    'maintenance sha256:new-api sha256:new-migrate sha256:new-config document-hash';
  const accepted = runRecover(script, { rollbackApi: 'sha256:previous-api', codes: {} });
  assert.deepEqual([accepted.status, accepted.calls], [0, [rollback]]);
  assert.match(accepted.summary, /recovered: rolled back/u);
  const refused = runRecover(script, {
    rollbackApi: 'sha256:previous-api',
    codes: { rollback: 1 },
  });
  assert.deepEqual([refused.status, refused.calls], [0, [rollback, maintenance]]);
  assert.match(refused.summary, /recovered: entered maintenance/u);
  const first = runRecover(script, { rollbackApi: '', codes: {} });
  assert.deepEqual([first.status, first.calls], [0, [maintenance]]);
  const stuck = runRecover(script, {
    rollbackApi: 'sha256:previous-api',
    codes: { rollback: 1, maintenance: 1 },
  });
  assert.notEqual(stuck.status, 0, 'a failed maintenance fails the step');
});

test('tag and record follow web-cd: they run after a successful deploy, skip what a re-run already made, and only a scanned record becomes a Release', () => {
  const condition = (job) => /^ {4}if: (.+)$/mu.exec(job)?.[1];
  for (const name of ['tag', 'record'])
    assert.equal(condition(JOBS[name]), condition(WEB_JOBS[name]));
  const tag = steps(JOBS.tag).find(({ body }) => /already tagged \$IMAGE_TAG/u.test(body));
  assert.deepEqual(pairs(stepEnv(tag.body).DIGESTS), bundlePairs('needs.deploy.outputs.'));
  assert.match(tag.body, /for pair in "\$\{pairs\[@\]\}"; do/u);
  assert.match(JOBS.record, /gh release view "\$GIT_TAG"/u);
  const record = steps(JOBS.record).at(-1).body;
  assert.equal(stepEnv(steps(JOBS.record).at(-1).body).STAGE, 'api');
  const order = [
    'release-record.mjs record --stage="$STAGE"',
    'public-record-scan.mjs "$RUNNER_TEMP/record.md"',
    'cat "$RUNNER_TEMP/record.md" >> "$GITHUB_STEP_SUMMARY"',
    'gh release create',
  ].map((text) => record.indexOf(text));
  assert.ok(
    order.every((position) => position >= 0),
    JSON.stringify(order),
  );
  assert.deepEqual(
    [...order].sort((left, right) => left - right),
    order,
  );
  assert.match(
    record,
    /gh release create "\$GIT_TAG" --repo "\$GITHUB_REPOSITORY" --target "\$GITHUB_SHA" \\$/mu,
  );
  assert.match(
    steps(JOBS.deploy).find(({ name }) => name === 'Name the deploy tags').body,
    /release-record\.mjs tags --stage=api --run-number="\$GITHUB_RUN_NUMBER"/u,
  );
});

// 배포 입력: 그 workflow가 build하는 image의 Dockerfile·COPY 원본·.dockerignore, 그 workflow가 대조하는 SSM document의 원본·
// 생성본, 그 workflow 자신과 그것이 부르는 CD composite action. 배포 입력 파일마다 그 입력을 배포하는 workflow만 걸린다(API 묶음 조각·document 원본은 api-cd만,
// web document 원본은 web-cd만, 공유 package·lockfile·.dockerignore·두 document가 담는 lib.sh는 둘 다). filter는 배포 입력
// 밖의 tracked 파일을 걸지 않는다.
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
const INPUTS = {
  'web-cd': new Set([
    ...expand([
      ...copySources(repoRoot, 'apps/web/docker/Dockerfile', ''),
      ...copySources(repoRoot, 'infra/user-host/ingress/Dockerfile', 'infra/user-host/ingress'),
      'infra/user-host/ingress',
    ]),
    'apps/web/docker/Dockerfile',
    '.dockerignore',
    SCRIPT_PATH,
    ROLLOUT_PATH,
    LIB_PATH,
    COMPOSE_PATH,
    DOCUMENT_PATH,
    '.github/workflows/web-cd.yml',
    DEPLOY_WORKFLOW,
    ...expand(localActions(read('.github/workflows/web-cd.yml'))),
  ]),
  'api-cd': new Set([
    ...expand(copySources(repoRoot, 'apps/api/docker/Dockerfile', '')),
    ...expand(copySources(repoRoot, 'infra/observability/Dockerfile', 'infra/observability')),
    'apps/api/docker/Dockerfile',
    'infra/observability/Dockerfile',
    '.dockerignore',
    API_SCRIPT_PATH,
    API_ROLLOUT_PATH,
    LIB_PATH,
    API_COMPOSE_PATH,
    SECRET_BUNDLE_PATH,
    SECRET_CONTRACT_PATH,
    API_DOCUMENT_PATH,
    // 합성 계정 one-off document는 Owner가 보내지만 같은 API 기록의 image·조각으로 돌므로 백오피스 첫 owner 등록 document처럼
    // API 배포 입력 경로 안에 둔다(그 원본·생성본이 바뀌면 API CD가 다시 돈다).
    SYNTHETIC_ACCOUNT_SCRIPT_PATH,
    SYNTHETIC_ACCOUNT_DOCUMENT_PATH,
    '.github/workflows/api-cd.yml',
    DEPLOY_WORKFLOW,
    ...expand(localActions(read('.github/workflows/api-cd.yml'))),
  ]),
};
// 서비스별 배포 입력 경로 목록(배포 계획 원본). 상위 배포 workflow는 그 합집합으로 main push를 받아 목록 경로가 바뀐 서비스의
// CD만 부른다(deploy-plan.test.mjs가 합집합을 대조한다).
const FILTERS = { 'web-cd': SERVICES.web.paths, 'api-cd': SERVICES.api.paths };
const triggered = (path) => Object.keys(FILTERS).filter((name) => triggers(path, FILTERS[name]));
const deploys = (path) => Object.keys(INPUTS).filter((name) => INPUTS[name].has(path));

test('every deploy input triggers exactly the workflows that deploy it and the filters take nothing else', () => {
  for (const name of Object.keys(INPUTS))
    for (const path of INPUTS[name])
      assert.ok(tracked.includes(path), `${name}: ${path} is tracked`);
  const wrong = tracked
    .filter((path) => triggered(path).join() !== deploys(path).join())
    .map((path) => `${path}: triggers [${triggered(path)}], deploys [${deploys(path)}]`);
  assert.deepEqual(wrong, []);
  for (const [path, expected] of [
    ['infra/user-host/api/compose.yml', ['api-cd']],
    [API_SCRIPT_PATH, ['api-cd']],
    [API_ROLLOUT_PATH, ['api-cd']],
    [API_DOCUMENT_PATH, ['api-cd']],
    [SECRET_BUNDLE_PATH, ['api-cd']],
    ['apps/api/src/main.ts', ['api-cd']],
    ['packages/database/prisma/schema.prisma', ['api-cd']],
    ['infra/database/migrate-deploy.sh', ['api-cd']],
    [SCRIPT_PATH, ['web-cd']],
    [DOCUMENT_PATH, ['web-cd']],
    [COMPOSE_PATH, ['web-cd']],
    ['apps/web/package.json', ['web-cd']],
    ['packages/eslint-config/base.mjs', ['web-cd']],
    [LIB_PATH, ['web-cd', 'api-cd']],
    ['packages/shared/package.json', ['web-cd', 'api-cd']],
    ['packages/legal/contract/src/contract.ts', ['web-cd', 'api-cd']],
    ['packages/eslint-config/package.json', ['web-cd', 'api-cd']],
    ['pnpm-lock.yaml', ['web-cd', 'api-cd']],
    ['.dockerignore', ['web-cd', 'api-cd']],
    ['infra/observability/prometheus/rules/host-alerts.yml', ['api-cd']],
    ['infra/observability/alloy/pipeline.alloy', ['api-cd']],
    ['infra/observability/Dockerfile', ['api-cd']],
    ['infra/observability/compose.base.yml', []],
    ['infra/observability/README.md', []],
    ['infra/observability/prometheus/tests/host-alerts.test.yml', []],
    ['infra/observability/alertmanager/alertmanager.yml.template', []],
    ['docs/README.md', []],
    ['infra/user-host/scripts/ssm-document.mjs', []],
  ]) {
    assert.ok(tracked.includes(path), path);
    assert.deepEqual(triggered(path), expected, path);
  }
  for (const filter of FILTERS['api-cd'])
    assert.ok(
      tracked.some((path) => triggers(path, [filter])),
      `${filter} matches a tracked deploy input`,
    );
});

test('the newer-change check compares the same paths as the api-cd trigger', () => {
  const script = read('infra/user-host/scripts/deploy-inputs-current.sh');
  assert.match(script, /release\/scripts\/deploy-plan\.mjs" paths "\$\{3:-web\}"/u);
  assert.deepEqual(
    [...pathspecs('api')].sort(),
    FILTERS['api-cd']
      .map((path) => path.replace(/\/\*\*$/u, '').replace(/^!/u, ':(exclude)'))
      .sort(),
  );
});

// Phase D8: API source map은 배포 build 줄과 같은 build 인자로 내보내기 target에서 꺼내고, upload job은 web-cd와 같은 모양이다
// (artifact 이름과 project secret만 다름).
test('the export step builds the source-maps target with the deploy build arguments before any credential', () => {
  const list = steps(JOBS.build);
  const exportIndex = list.findIndex(
    ({ name }) => name === 'Export the source maps of the deploy build',
  );
  assert.ok(exportIndex > 0);
  const exportStep = list[exportIndex].body;
  const build = list[stepIndex(list, /docker buildx build --builder "\$BUILDER"/u)].body;
  const line = stepEnv(build)
    .IMAGES.split('\n')
    .find((entry) => entry.startsWith('api '));
  const [, context, ...flags] = line.split(' ');
  assert.equal(context, '.');
  assert.equal(
    stepEnv(exportStep).FLAGS,
    flags.join(' ').replace('--target runtime', '--target source-maps'),
  );
  const script = runScript(exportStep);
  assert.match(
    script,
    /docker buildx build --builder api-cd --platform linux\/amd64 --provenance=false "\$\{flags\[@\]\}"/u,
  );
  assert.match(script, /--output "type=local,dest=\$RUNNER_TEMP\/source-maps" \.$/mu);
  assert.doesNotMatch(script, /--attest|--sbom|--push|secret/u);
  assert.match(exportStep, /^ {8}if: \$\{\{ steps\.decide\.outputs\.deploy == 'true' \}\}$/mu);
  const decide = stepIndex(list, /deploy-plan\.mjs decide/u);
  const assume = stepIndex(list, /configure-aws-credentials@/u);
  assert.ok(decide < exportIndex && exportIndex < assume);
  assert.match(
    JOBS.build,
    /^ {6}source_maps: \$\{\{ steps\.source-maps\.outputs\.source_maps \}\}$/mu,
  );
  assert.match(read('apps/api/docker/Dockerfile'), /^FROM scratch AS source-maps$/mu);
});

test('the upload job is the web-cd upload job with the API artifact and project', () => {
  assert.equal(
    JOBS['upload-source-maps'],
    WEB_JOBS['upload-source-maps']
      .replace(/^ {2}# [\s\S]*?(?=^ {2}upload-source-maps:)/mu, '')
      .replace('name: web-source-maps', 'name: api-source-maps')
      .replace('secrets.SENTRY_WEB_PROJECT', 'secrets.SENTRY_API_PROJECT')
      .concat(''),
  );
  assert.match(JOBS.deploy, /^ {4}needs: build$/mu, 'the deploy does not wait on the upload');
  assert.doesNotMatch(`${JOBS.deploy}${JOBS.tag}${JOBS.record}`, /upload-source-maps/u);
});

// Auth 합성 계정 smoke(auth e2e verification D-AEV3, VO-13): 외부 smoke action의 Auth 단계는 같은 composite step 안에서 host
// smoke 다음에 돌고 자기 continue-on-error가 없다. 그래서 Auth 실패가 caller step(id smoke)의 실패가 되어 위 되돌림·실패 step으로
// 이어진다. Auth 단계는 새 배포(deploy)에서만 label을 받고 rollback·maintenance에서는 label이 비어 돌지 않는다.
test('the Auth smoke runs inside the recovering smoke step only for a deploy and reads its own smoke account', () => {
  const caller = /^ {6}- name: Smoke the public host from outside\n((?: {8}.*\n)+)/mu.exec(
    read('.github/workflows/api-cd.yml'),
  )?.[1];
  assert.ok(caller, 'the smoke caller step exists');
  assert.match(caller, /^ {8}id: smoke$/mu);
  assert.match(caller, /^ {8}continue-on-error: true$/mu);
  assert.match(caller, /^ {8}uses: \.\/\.github\/actions\/cd-external-smoke$/mu);
  const given = (name) => new RegExp(`^ {10}${name}: (.+)$`, 'mu').exec(caller)?.[1];
  assert.equal(given('auth-email'), '${{ secrets.DORMDURI_AUTH_SMOKE_API_EMAIL }}');
  assert.equal(given('auth-password'), '${{ secrets.DORMDURI_AUTH_SMOKE_API_PASSWORD }}');
  const labelFor = (action) =>
    evaluate(given('auth-label'), { steps: { request: { outputs: { action } } } });
  assert.equal(labelFor('deploy'), 'API CD Auth 단계');
  // API는 Web보다 먼저 올라가 직전 ingress를 만날 수 있으므로 닫힌 화면은 되돌리는 실패가 아니다.
  assert.equal(given('ops-closed'), 'skip');
  assert.equal(labelFor('rollback'), '');
  assert.equal(labelFor('maintenance'), '');

  const list = steps(JOBS.deploy);
  const at = (name) => list.findIndex((step) => step.name === name);
  const auth = at('Smoke the Auth flow with the synthetic account');
  assert.equal(
    auth,
    at('Smoke the public host from outside') + 1,
    'the Auth step follows the host smoke',
  );
  assert.ok(auth < at('Roll back after a failed external smoke'));
  assert.equal(
    list[auth].body.match(/continue-on-error:/gu)?.length,
    1,
    'only the caller continue-on-error, so an Auth failure fails the smoke step',
  );
  const action = read('.github/actions/cd-external-smoke/action.yml');
  assert.doesNotMatch(
    action.slice(action.indexOf('    - name: Smoke the Auth flow with the synthetic account')),
    /continue-on-error/u,
  );
});
