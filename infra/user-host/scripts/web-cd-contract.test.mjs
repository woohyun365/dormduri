// web-cd.yml의 결정적 검사(D-WB5·D-WB7). 실제 AWS·GitHub 동작은 Phase 4 첫 실행이 확인하고, 여기서는 workflow 글이
// 신뢰 경계를 지키는지 본다: job별 권한과 environment, 직렬화, attestation 이름·조건·순서, provenance 검증 조건과 순서,
// mask 순서, role secret 위치, artifact upload은 build job의 source map 하나뿐, node별 SSM 조회 없음, 배포 입력 경로 목록(배포 계획
// infra/release/scripts/deploy-plan.mjs 원본)과 두 Dockerfile 입력의 일치, 비교용 build가 push·배포되지 않음.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'vitest';
import { fileURLToPath } from 'node:url';

import { pathspecs, SERVICES } from '../../release/scripts/deploy-plan.mjs';
import {
  copySources as dockerfileCopySources,
  evaluate,
  jobs,
  permissions,
  pairs,
  readWorkflow,
  runScript,
  stepEnv,
  stepIndex,
  steps,
  triggers,
} from './cd-workflow-text.mjs';

const repoRoot = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const read = (path) => readFileSync(resolve(repoRoot, path), 'utf8');
// composite action(.github/actions/cd-*)까지 펼친 글이다(cd-workflow-text.mjs readWorkflow).
const workflow = readWorkflow(repoRoot, '.github/workflows/web-cd.yml');
const sender = read('infra/user-host/scripts/ssm-send.sh');

const index = stepIndex;

const JOBS = jobs(workflow);

test('only the designated jobs hold write scopes, only deploy references the production environment and only the upload job the Sentry upload environment', () => {
  assert.match(workflow, /^permissions:\n {2}contents: read\n\n/mu);
  assert.deepEqual(Object.keys(JOBS), ['build', 'upload-source-maps', 'deploy', 'tag', 'record']);
  assert.deepEqual(permissions(JOBS.build), { contents: 'read', 'id-token': 'write' });
  assert.deepEqual(permissions(JOBS['upload-source-maps']), { contents: 'read' });
  assert.match(JOBS['upload-source-maps'], /^ {4}environment: sentry-upload$/mu);
  assert.deepEqual(permissions(JOBS.deploy), {
    contents: 'read',
    'id-token': 'write',
    attestations: 'write',
  });
  assert.deepEqual(permissions(JOBS.tag), { contents: 'read', 'id-token': 'write' });
  assert.deepEqual(permissions(JOBS.record), { contents: 'write' });
  assert.match(JOBS.deploy, /^ {4}environment: production$/mu);
  for (const name of ['build', 'tag', 'record'])
    assert.doesNotMatch(JOBS[name], /environment:/u, name);
});

// 직접 dispatch 실행은 workflow 단위로 host group에 줄 서고, 상위 배포 workflow가 부르면 부르는 job이 host group을 잡는다
// (infra/release/scripts/deploy-workflow-contract.test.mjs). 두 진입점 모두 실행 전체가 한 group에 묶인다.
test('one workflow-level concurrency group serializes every run without cancelling the running one', () => {
  const group = /^concurrency:\n {2}group: (.+)\n {2}cancel-in-progress: false$/mu.exec(
    workflow,
  )?.[1];
  assert.equal(
    evaluate(group, { github: { event_name: 'workflow_dispatch', run_id: '9' }, inputs: {} }),
    'user-host-production',
  );
  assert.notEqual(
    evaluate(group, { github: { event_name: 'push', run_id: '9' }, inputs: { build: true } }),
    'user-host-production',
  );
  assert.doesNotMatch(Object.values(JOBS).join('\n'), /concurrency:/u);
});

test('the publish role ARN is a repository secret and the deploy role ARN is read only by the environment job', () => {
  const roles = (job) =>
    [...job.matchAll(/role-to-assume: \$\{\{ secrets\.([A-Z_]+) \}\}/gu)].map((m) => m[1]);
  assert.deepEqual(roles(JOBS.build), ['AWS_PUBLISH_ROLE_ARN']);
  assert.deepEqual(roles(JOBS.tag), ['AWS_PUBLISH_ROLE_ARN']);
  assert.deepEqual(roles(JOBS.deploy), ['AWS_DEPLOY_ROLE_ARN']);
  assert.deepEqual(roles(JOBS.record), []);
  assert.equal(
    (workflow.match(/role-to-assume:/gu) ?? []).length,
    3,
    'no role is assumed elsewhere',
  );
  assert.doesNotMatch(workflow, /arn:aws/u);
});

test('the account ID mask is on and the registry host is masked before the login prints it', () => {
  for (const [name, job] of Object.entries(JOBS)) {
    const list = steps(job);
    for (const step of list.filter(({ body }) => /configure-aws-credentials@/u.test(body))) {
      assert.match(step.body, /mask-aws-account-id: true/u, `${name}: ${step.name}`);
    }
    const login = index(list, /amazon-ecr-login@/u);
    if (login < 0) continue;
    assert.match(list[login].body, /mask-password: 'true'/u, name);
    const mask = list[login - 1];
    assert.equal(mask.name, 'Mask the registry host', `${name}: the mask step precedes the login`);
    assert.match(mask.body, /aws sts get-caller-identity --query Account --output text/u);
    assert.match(
      mask.body,
      /echo "::add-mask::\$account\.dkr\.ecr\.\$AWS_REGION\.amazonaws\.com"/u,
    );
    assert.doesNotMatch(mask.body, /env:/u, `${name}: an env value would print in the step header`);
    list.forEach((step, position) => {
      if (/steps\.ecr\.outputs\.registry/u.test(step.body)) {
        assert.ok(position > login, `${name}: ${step.name} reads the registry after the login`);
      }
    });
  }
});

// configure-aws-credentials는 assume한 role의 unique ID(AROA…)를 끌 수 없게 찍는다. AROA 뒤 16자를 base32로 풀면 앞 48bit의
// 가운데 40bit(첫 bit와 끝 7bit 사이)가 account ID라서, AROA 뒤 9자(45bit)는 첫 bit, account ID와 끝 7bit 중 앞 4bit로
// 정해진다. 9자를 가리면 남는 글자에 account ID bit가 없다.
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32(bytes) {
  let bits = '';
  for (const byte of bytes) bits += byte.toString(2).padStart(8, '0');
  return bits
    .match(/.{5}/gu)
    .map((chunk) => BASE32[Number.parseInt(chunk, 2)])
    .join('');
}
function syntheticRoleId(account, top, seed) {
  const head = (BigInt(top) << 47n) | (BigInt(account) << 7n) | BigInt(seed & 0x7f);
  const bytes = [
    ...Array.from({ length: 6 }, (_, i) => Number((head >> BigInt(40 - 8 * i)) & 0xffn)),
  ];
  for (let i = 0; i < 4; i += 1) bytes.push((seed * 37 + i * 101) & 0xff);
  return `AROA${base32(bytes)}Q`;
}
function accountOf(roleId) {
  let bits = '';
  for (const char of roleId.slice(4, 20)) bits += BASE32.indexOf(char).toString(2).padStart(5, '0');
  const head = BigInt(`0b${bits.slice(0, 48)}`);
  return ((head & 0x7fffffffff80n) >> 7n).toString().padStart(12, '0');
}
const runMask = (script, roleArn) =>
  spawnSync('bash', ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', script], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, ROLE_ARN: roleArn },
  });

test('the account part of every assumed role ID is masked before the action prints it', () => {
  const scripts = [];
  for (const [name, job] of Object.entries(JOBS)) {
    const list = steps(job);
    list.forEach((step, position) => {
      if (!/configure-aws-credentials@/u.test(step.body)) return;
      const secret = /role-to-assume: \$\{\{ secrets\.([A-Z_]+) \}\}/u.exec(step.body)[1];
      const mask = list[position - 1];
      assert.equal(mask?.name, 'Mask the account part of the role ID', `${name}: ${step.name}`);
      assert.ok(
        mask.body.includes(`ROLE_ARN: \${{ secrets.${secret} }}`),
        `${name}: the mask reads the ARN secret of the role it masks`,
      );
      scripts.push(runScript(mask.body));
    });
  }
  assert.equal(scripts.length, 3);
  assert.equal(new Set(scripts).size, 1, 'every job runs the same mask script');

  for (const account of ['123456789012', '012345678901', '999999999999', '000000000001']) {
    const result = runMask(scripts[0], `arn:aws:iam::${account}:role/example`);
    assert.equal(result.status, 0, result.stderr);
    const masks = result.stdout
      .trim()
      .split('\n')
      .map((line) => /^::add-mask::(AROA[A-Z2-7]{9})$/u.exec(line)?.[1]);
    assert.equal(masks.length, 32, result.stdout);
    assert.ok(masks.every(Boolean), result.stdout);
    for (const top of [0, 1]) {
      for (const seed of [0, 1, 8, 77, 120, 255]) {
        const roleId = syntheticRoleId(account, top, seed);
        assert.equal(accountOf(roleId), account, 'the fixture follows the account ID decoding');
        assert.equal(
          masks.filter((mask) => roleId.startsWith(mask)).length,
          1,
          `${account} top ${top} seed ${seed}`,
        );
      }
    }
  }
  // Only the masked 13 characters depend on the account ID: accounts that differ in the lowest bit share the rest.
  const even = syntheticRoleId('123456789012', 1, 77);
  const odd = syntheticRoleId('123456789013', 1, 77);
  assert.notEqual(even.slice(0, 13), odd.slice(0, 13));
  assert.equal(even.slice(13), odd.slice(13));
  for (const roleArn of ['', 'arn:aws:iam::12345678901:role/example', 'not-an-arn']) {
    const result = runMask(scripts[0], roleArn);
    assert.notEqual(result.status, 0, `${JSON.stringify(roleArn)} stops the job`);
    assert.doesNotMatch(result.stdout, /::add-mask::/u);
  }
});

test('no workflow value reaches a step through an unmasked variable', () => {
  assert.doesNotMatch(workflow, /\$\{\{\s*vars\./u, 'a variable value prints in the step header');
  assert.match(
    JOBS.build,
    /NEXT_PUBLIC_CLOUDFLARE_WEB_ANALYTICS_TOKEN: \$\{\{ secrets\.CLOUDFLARE_WEB_ANALYTICS_TOKEN \}\}/u,
  );
});

test('attestations are made only on the build path, after approval, with literal subject names and the build digests', () => {
  const list = steps(JOBS.deploy);
  const attests = list.filter(({ body }) => /actions\/attest@/u.test(body));
  assert.deepEqual(
    attests.map(({ body }) => [
      /subject-name: (\S+)/u.exec(body)?.[1],
      /subject-digest: (.+)/u.exec(body)?.[1].trim(),
      /if: (.+)/u.exec(body)?.[1].trim(),
    ]),
    [
      ['dormduri/web', '${{ needs.build.outputs.web_digest }}', '${{ inputs.build }}'],
      ['dormduri/ingress', '${{ needs.build.outputs.ingress_digest }}', '${{ inputs.build }}'],
    ],
  );
  assert.doesNotMatch(
    JOBS.build,
    /actions\/attest@/u,
    'nothing reaches the public log before approval',
  );
  for (const name of ['tag', 'record']) assert.doesNotMatch(JOBS[name], /actions\/attest@/u);
  for (const { body } of attests) assert.match(body, /push-to-registry: false/u);
});

test('every run step uses bash with pipefail so a piped failure stops the step', () => {
  assert.match(workflow, /^defaults:\n {2}run:\n {4}shell: bash$/mu);
  assert.doesNotMatch(workflow, /^ +shell: (?!bash$)/mu);
});

test('only main runs reach the environment job', () => {
  assert.match(JOBS.deploy, /^ {4}if: \$\{\{ [^\n]*github\.ref == 'refs\/heads\/main'/mu);
  assert.match(JOBS.build, /^ {4}if: \$\{\{ inputs\.build \}\}$/mu);
  // build 경로는 상위 배포 workflow(main push·main dispatch)만 부른다. 이 workflow는 push를 직접 받지 않는다.
  assert.match(workflow, /^ {2}workflow_call:\n {4}inputs:\n {6}build:\n/mu);
  assert.doesNotMatch(workflow, /^ {2}push:/mu);
});

test('provenance is verified for both digests before anything is sent to the host', () => {
  const list = steps(JOBS.deploy);
  const verify = index(list, /gh attestation verify/u);
  const send = index(list, /ssm-send\.sh/u);
  const lastAttest = list.map(({ body }) => /actions\/attest@/u.test(body)).lastIndexOf(true);
  assert.ok(verify > lastAttest && verify < send, 'attest → verify → send');
  const body = list[verify].body;
  assert.match(
    body,
    /--signer-workflow "\$GITHUB_REPOSITORY\/\.github\/workflows\/\$SIGNER_WORKFLOW"/u,
  );
  assert.equal(stepEnv(body).SIGNER_WORKFLOW, 'web-cd.yml');
  assert.deepEqual(pairs(stepEnv(body).DIGESTS), [
    ['web', '${{ steps.request.outputs.web_digest }}'],
    ['ingress', '${{ steps.request.outputs.ingress_digest }}'],
  ]);
  assert.equal(stepEnv(body).DISPATCH_MAY_DIFFER, '', 'both images come from one source commit');
  assert.match(body, /--source-ref refs\/heads\/main/u);
  assert.match(body, /--deny-self-hosted-runners/u);
  assert.match(body, /--source-digest "\$GITHUB_SHA"/u, 'a push run deploys only its own commit');
  assert.match(body, /release-record\.mjs match/u, 'a dispatch pair must match its deploy record');
  for (const [label, pattern] of [
    ['the document hash check', /describe-document/u],
    ['the SBOM check', /release-record\.mjs check-sbom/u],
    ['the deploy record plan', /release-record\.mjs plan/u],
    ['the newer change check', /deploy-inputs-current\.sh/u],
  ]) {
    const position = index(list, pattern);
    assert.ok(position >= 0 && position < send, `${label} runs before sending`);
  }
});

test('a stopped run writes its stop condition and only a scanned stage record becomes a Release', () => {
  const deploy = steps(JOBS.deploy);
  const last = deploy.at(-1);
  assert.match(last.body, /if: \$\{\{ failure\(\) \}\}/u);
  assert.match(last.body, />> "\$GITHUB_STEP_SUMMARY"/u);
  const record = steps(JOBS.record).at(-1).body;
  const order = [
    'release-record.mjs record',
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
});

test('the deploy tag goes on the run commit and the stage record names the deployed source', () => {
  // GITHUB_TOKEN has no Workflows permission, so it cannot tag a commit whose workflow files differ
  // from the default branch main (a rollback dispatch hit 403). Push runs tag their source commit anyway.
  const record = steps(JOBS.record).at(-1).body;
  assert.match(
    record,
    /gh release create "\$GIT_TAG" --repo "\$GITHUB_REPOSITORY" --target "\$GITHUB_SHA" \\$/mu,
  );
  assert.doesNotMatch(record, /--target "\$SOURCE"/u);
  assert.match(record, /--source="\$SOURCE"/u);
  assert.match(record, /^ {10}SOURCE: \$\{\{ needs\.deploy\.outputs\.source_commit \}\}$/mu);
});

test('the only workflow artifact is the source maps of a deploy build, kept for a day, and no per-node SSM invocation is read', () => {
  assert.equal((workflow.match(/actions\/upload-artifact@/gu) ?? []).length, 1);
  const keep = steps(JOBS.build).find(({ body }) => /actions\/upload-artifact@/u.test(body));
  assert.ok(keep, 'the build job keeps the source maps');
  assert.match(
    keep.body,
    /^ {8}if: \$\{\{ steps\.source-maps\.outputs\.source_maps == 'true' \}\}$/mu,
  );
  assert.match(keep.body, /^ {10}name: web-source-maps$/mu);
  assert.match(keep.body, /^ {10}path: \$\{\{ runner\.temp \}\}\/source-maps$/mu);
  assert.match(keep.body, /^ {10}retention-days: 1$/mu);
  for (const [name, job] of Object.entries(JOBS))
    if (name !== 'upload-source-maps') assert.doesNotMatch(job, /download-artifact/u, name);
  for (const source of [workflow, sender]) {
    assert.doesNotMatch(source, /list-command-invocations|get-command-invocation/u);
  }
  assert.match(sender, /list-commands --command-id/u);
  assert.match(sender, /echo "::add-mask::\$command_id"/u);
});

test('dispatch inputs reach shell steps only through the environment', () => {
  for (const { name, body } of Object.values(JOBS).flatMap(steps)) {
    const run = /^ {8}run: ([\s\S]*)$/mu.exec(body)?.[1] ?? '';
    assert.doesNotMatch(run, /\$\{\{\s*(?:inputs|github\.event)\./u, name);
  }
});

const copySources = (dockerfile, context) => dockerfileCopySources(repoRoot, dockerfile, context);
const covered = (path, filters) => triggers(path, filters);

test('the push path filter covers every Dockerfile input and matches the stale-run check', () => {
  // 배포 입력 경로 목록(상위 배포 workflow가 main push를 받는 합집합의 web 몫).
  const paths = SERVICES.web.paths;
  for (const source of [
    ...copySources('apps/web/docker/Dockerfile', ''),
    ...copySources('infra/user-host/ingress/Dockerfile', 'infra/user-host/ingress'),
  ]) {
    assert.ok(
      covered(source.replace(/\/$/u, ''), paths),
      `${source} is not in the push path filter`,
    );
  }
  for (const required of [
    '.dockerignore',
    'apps/web/docker/**',
    'infra/user-host/compose.yml',
    'infra/user-host/ingress/**',
    'infra/user-host/ssm/**',
    '.github/workflows/web-cd.yml',
  ]) {
    assert.ok(paths.includes(required), required);
  }
  const script = read('infra/user-host/scripts/deploy-inputs-current.sh');
  assert.match(script, /release\/scripts\/deploy-plan\.mjs" paths "\$\{3:-web\}"/u);
  assert.deepEqual(
    [...pathspecs('web')].sort(),
    paths.map((path) => path.replace(/\/\*\*$/u, '').replace(/^!/u, ':(exclude)')).sort(),
    'the newer-change check compares the same paths as the trigger',
  );
  assert.match(
    workflow,
    /run: bash infra\/user-host\/scripts\/deploy-inputs-current\.sh "\$GITHUB_SHA" origin\/main/u,
  );
});

// web 묶음 입력은 web-cd를 걸고 API 묶음 입력(infra/user-host/api/**)은 걸지 않는다(api-cd 몫, D-AB11).
test('the push path filter takes the web bundle inputs and leaves the API bundle inputs to api-cd', () => {
  const paths = SERVICES.web.paths;
  for (const path of [
    'infra/user-host/compose.yml',
    'infra/user-host/ssm/deploy.sh',
    'infra/user-host/ssm/lib.sh',
    'infra/user-host/ingress/conf.d/dormduri.conf',
  ])
    assert.equal(triggers(path, paths), true, path);
  for (const path of [
    'infra/user-host/api/compose.yml',
    'infra/user-host/api/ssm/deploy-api.sh',
    'infra/user-host/api/ssm/dormduri-api-deploy.json',
    'apps/api/src/main.ts',
  ])
    assert.equal(triggers(path, paths), false, path);
});

// recover step의 script를 가짜 ssm-send.sh 위에서 돌린다. codes는 동작별 exit code, 결과는 보낸 동작 순서·exit·요약.
function runRecover(script, { rollbackWeb, codes }) {
  const root = mkdtempSync(join(tmpdir(), 'web-cd-recover-'));
  try {
    mkdirSync(join(root, 'infra/user-host/scripts'), { recursive: true });
    writeFileSync(
      join(root, 'infra/user-host/scripts/ssm-send.sh'),
      `echo "$1 $2 $3 $4" >> "$CALLS"\ncase "$1" in rollback) exit ${codes.rollback ?? 0} ;; maintenance) exit ${codes.maintenance ?? 0} ;; esac\nexit 9\n`,
    );
    const env = {
      PATH: process.env.PATH,
      CALLS: join(root, 'calls'),
      GITHUB_STEP_SUMMARY: join(root, 'summary'),
      ROLLBACK_DIGESTS: rollbackWeb ? `${rollbackWeb} sha256:previous-ingress` : '',
      DIGESTS: 'sha256:new-web sha256:new-ingress',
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

test('a failed external smoke of a deploy rolls back or enters maintenance, then fails the job', () => {
  const list = steps(JOBS.deploy);
  const at = (name) => list.findIndex((step) => step.name === name);
  const smoke = list[at('Smoke the public host from outside')];
  const recover = list[at('Roll back after a failed external smoke')];
  const fail = list[at('Fail when the external smoke failed')];
  assert.ok(smoke && recover && fail, 'the smoke, recover and fail steps exist');
  assert.match(smoke.body, /id: smoke\n/u);
  assert.match(
    smoke.body,
    /continue-on-error: true/u,
    'a smoke failure must reach the recover step',
  );
  assert.match(
    recover.body,
    /if: \$\{\{ steps\.smoke\.outcome == 'failure' && steps\.request\.outputs\.action == 'deploy' \}\}/u,
  );
  assert.match(fail.body, /if: \$\{\{ steps\.smoke\.outcome == 'failure' \}\}/u);
  assert.match(fail.body, /exit 1/u);
  assert.ok(
    at('Smoke the public host from outside') < at('Roll back after a failed external smoke'),
  );
  assert.ok(
    at('Roll back after a failed external smoke') < at('Fail when the external smoke failed'),
  );

  // 점검 mode 요청이면 smoke도 점검 mode 경로를 본다. 되돌림은 기록의 직전 쌍, 점검 mode는 실패한 쌍을 같은 순서로 보낸다.
  assert.equal(
    stepEnv(smoke.body).MODE,
    "${{ steps.request.outputs.action == 'maintenance' && 'maintenance' || 'serving' }}",
  );
  const pair =
    '${{ steps.request.outputs.web_digest }} ${{ steps.request.outputs.ingress_digest }}';
  const send = list.find(({ body }) =>
    /ssm-send\.sh "\$ACTION" "\$\{digests\[@\]\}" "\$HASH"/u.test(body),
  );
  assert.equal(stepEnv(send.body).DIGESTS, pair);
  assert.equal(stepEnv(recover.body).DIGESTS, pair);
  assert.equal(
    stepEnv(recover.body).ROLLBACK_DIGESTS,
    '${{ steps.plan.outputs.rollback_web }} ${{ steps.plan.outputs.rollback_ingress }}',
  );
  const script = runScript(recover.body);
  const rollback = 'rollback sha256:previous-web sha256:previous-ingress document-hash';
  const maintenance = 'maintenance sha256:new-web sha256:new-ingress document-hash';
  const accepted = runRecover(script, { rollbackWeb: 'sha256:previous-web', codes: {} });
  assert.deepEqual(
    [accepted.status, accepted.calls],
    [0, [rollback]],
    'an accepted rollback ends the recovery',
  );
  assert.match(accepted.summary, /recovered: rolled back/u);
  const refused = runRecover(script, {
    rollbackWeb: 'sha256:previous-web',
    codes: { rollback: 1 },
  });
  assert.deepEqual(
    [refused.status, refused.calls],
    [0, [rollback, maintenance]],
    'a refused rollback falls through to maintenance of the failed pair',
  );
  assert.match(refused.summary, /recovered: entered maintenance/u);
  const first = runRecover(script, { rollbackWeb: '', codes: {} });
  assert.deepEqual(
    [first.status, first.calls],
    [0, [maintenance]],
    'no previous pair enters maintenance',
  );
  const stuck = runRecover(script, {
    rollbackWeb: 'sha256:previous-web',
    codes: { rollback: 1, maintenance: 1 },
  });
  assert.notEqual(stuck.status, 0, 'a failed maintenance fails the step');
});

test('tag and record run after a successful deploy even when build was skipped, and record does not wait on tag', () => {
  const condition = (job) => /^ {4}if: (.+)$/mu.exec(job)?.[1];
  assert.equal(
    condition(JOBS.tag),
    "${{ !cancelled() && needs.deploy.result == 'success' && needs.deploy.outputs.action != 'maintenance' }}",
  );
  assert.equal(condition(JOBS.record), "${{ !cancelled() && needs.deploy.result == 'success' }}");
  assert.match(
    JOBS.tag,
    /already tagged \$IMAGE_TAG/u,
    'a re-run tag job skips a tag it already added',
  );
  assert.match(
    JOBS.record,
    /gh release view "\$GIT_TAG"/u,
    'a re-run record job keeps the Release it made',
  );
});

test('the build tools are pinned images from the inventory', async () => {
  const { loadImageInventory, resolveImageReference } =
    await import('../../tooling/scripts/artifacts/image-inventory.mjs');
  const inventory = loadImageInventory(repoRoot);
  for (const [name, variable] of [
    ['web-cd-buildkit', 'BUILDKIT_IMAGE'],
    ['web-cd-sbom-scanner', 'SBOM_SCANNER_IMAGE'],
  ]) {
    const image = inventory.images.find((candidate) => candidate.name === name);
    assert.ok(image, name);
    assert.equal(image.ownerPath, '.github/workflows/web-cd.yml');
    const reference = resolveImageReference(repoRoot, image);
    assert.match(
      workflow,
      new RegExp(`^ {2}${variable}: ${reference.replace(/[.*+?^${}()|[\]\\/]/gu, '\\$&')}$`, 'mu'),
    );
  }
  assert.match(JOBS.build, /--driver-opt "image=\$BUILDKIT_IMAGE"/u);
  // cd-oci-build는 `images` 줄(web·ingress)마다 이 build 명령 하나를 돈다.
  assert.equal(
    (JOBS.build.match(/--attest "type=sbom,generator=\$SBOM_SCANNER_IMAGE"/gu) ?? []).length,
    1,
  );
  const lines = stepEnv(
    steps(JOBS.build).find(({ body }) => /docker buildx build/u.test(body)).body,
  )
    .IMAGES.split('\n')
    .filter(Boolean);
  assert.deepEqual(
    lines.map((line) => line.split(' ')[0]),
    ['web', 'ingress', 'web-comparison'],
  );
  // 비교용 build는 배포 build와 build 인자까지 같고 release만 고정 자리표시다(배포 판정용, push·배포하지 않음).
  assert.equal(
    lines[2]
      .replace(/^web-comparison /u, 'web ')
      .replace('NEXT_PUBLIC_WEB_RELEASE=comparison', 'NEXT_PUBLIC_WEB_RELEASE=${{ github.sha }}'),
    lines[0],
  );
  assert.equal(SERVICES.web.manifests.web.layout, 'web-comparison');
  const pushStep = steps(JOBS.build).find(({ body }) => /docker:\/\/\$REGISTRY/u.test(body));
  assert.ok(pushStep, 'the build job pushes the scanned layouts');
  const push = pushStep.body;
  assert.deepEqual(stepEnv(push).IMAGES.split(' '), ['web', 'ingress']);
  assert.doesNotMatch(workflow, /web[-_]comparison_digest|dormduri\/web-comparison/u);
  assert.doesNotMatch(JOBS.build, /--sbom=/u, 'the default SBOM generator is a moving tag');
});

// Phase D8(Owner DRR-Q4·DRR-Q5): 배포 build와 비교 build가 Sentry 스위치 다섯을 켜고 Web DSN은 이름만 넘긴다. build job에는
// 업로드 token·조직·project가 없고, source map은 내보내기 target으로 꺼내 업로드 전용 environment의 job이 올린다.
const SENTRY_SWITCHES = [
  'NEXT_PUBLIC_SENTRY_ENABLED=1',
  'NEXT_PUBLIC_SENTRY_PRIVACY_APPROVED=1',
  'NEXT_PUBLIC_SENTRY_RELEASE_EVIDENCE_APPROVED=1',
  'SENTRY_SOURCE_MAP_UPLOAD_ENABLED=1',
  'SENTRY_RELEASE_EVIDENCE_APPROVED=1',
];
const buildStep = () =>
  steps(JOBS.build).find(({ body }) => /docker buildx build --builder "\$BUILDER"/u.test(body));
const imageLines = () => stepEnv(buildStep().body).IMAGES.split('\n').filter(Boolean);

test('the deploy and comparison builds turn on all five Sentry switches and take the Web DSN by name only', () => {
  for (const line of [imageLines()[0], imageLines()[2]]) {
    const args = line
      .split(' --build-arg ')
      .slice(1)
      .map((arg) => arg.split(' ')[0]);
    for (const value of SENTRY_SWITCHES)
      assert.ok(args.includes(value), `${line.split(' ')[0]}: ${value}`);
    assert.ok(args.includes('NEXT_PUBLIC_SENTRY_DSN'), 'the DSN build argument reads the step env');
    assert.doesNotMatch(
      line,
      /NEXT_PUBLIC_SENTRY_DSN=|SENTRY_RELEASE=|SENTRY_(?:AUTH_TOKEN|ORG|PROJECT)|--secret/u,
    );
  }
  assert.equal(stepEnv(buildStep().body).NEXT_PUBLIC_SENTRY_DSN, '${{ secrets.SENTRY_WEB_DSN }}');
  assert.doesNotMatch(JOBS.build, /secrets\.SENTRY_(?!WEB_DSN\b)|environment:/u);
});

// #820: 다섯째 승격 셋째 PR #1284의 Web CD 외부 smoke가 보호 화면 다섯의 307을 Web 200으로 기대해 되돌렸으므로, push 전에 배포할
// 쌍을 local ingress 뒤에서 실제로 요청한다. 배포 build 줄과 같은 build 인자, ingress 줄과 같은 context로 다시 build해 cache에서 꺼내고, 배포할 때만
// credential·push보다 앞에서 돈다.
test('the build job smokes the deploy pair behind a local ingress before any credential or push', () => {
  const list = steps(JOBS.build);
  const at = (name) => list.findIndex((step) => step.name === name);
  const smokeIndex = at('Smoke the built pair behind a local ingress before push');
  assert.ok(
    smokeIndex > at('Decide the deploy from the runtime manifests'),
    'after the deploy decision',
  );
  const credential = list.findIndex(({ body }) =>
    /cd-assume-role|configure-aws-credentials@/u.test(body),
  );
  const push = list.findIndex(({ body }) => /docker:\/\/\$REGISTRY/u.test(body));
  assert.ok(credential > smokeIndex, 'before any credential');
  assert.ok(push > smokeIndex, 'before the push');
  const smoke = list[smokeIndex].body;
  assert.match(smoke, /^ {8}if: \$\{\{ steps\.decide\.outputs\.deploy == 'true' \}\}$/mu);
  const [name, context, ...flags] = imageLines()[0].split(' ');
  assert.deepEqual([name, context], ['web', '.']);
  assert.equal(stepEnv(smoke).FLAGS, flags.join(' '));
  for (const key of ['NEXT_PUBLIC_CLOUDFLARE_WEB_ANALYTICS_TOKEN', 'NEXT_PUBLIC_SENTRY_DSN'])
    assert.equal(stepEnv(smoke)[key], stepEnv(buildStep().body)[key], key);
  const [ingressName, ingressContext, ...ingressFlags] = imageLines()[1].split(' ');
  assert.deepEqual([ingressName, ingressFlags], ['ingress', []]);
  const script = runScript(smoke);
  assert.match(
    script,
    /docker buildx build --builder web-cd --platform linux\/amd64 --provenance=false "\$\{flags\[@\]\}" \\\n\s+--load --tag dormduri-web:cd-smoke \.\n/u,
  );
  const ingressBuild =
    /docker buildx build --builder web-cd --platform linux\/amd64 --provenance=false \\\n\s+--load --tag dormduri-ingress:cd-smoke (\S+)\n/u.exec(
      script,
    );
  assert.equal(ingressBuild?.[1], ingressContext, 'the ingress image is the ingress line context');
  assert.match(
    script,
    /node infra\/user-host\/scripts\/ingress-smoke\.mjs --web-image=dormduri-web:cd-smoke \\\n\s+--ingress-image=dormduri-ingress:cd-smoke /u,
  );
});

test('the export step builds the source-maps target with the deploy build arguments before any credential', () => {
  const list = steps(JOBS.build);
  const exportIndex = list.findIndex(
    ({ name }) => name === 'Export the source maps of the deploy build',
  );
  assert.ok(exportIndex > 0);
  const exportStep = list[exportIndex].body;
  const [name, context, ...flags] = imageLines()[0].split(' ');
  assert.equal(name, 'web');
  assert.equal(stepEnv(exportStep).FLAGS, flags.join(' '));
  for (const key of ['NEXT_PUBLIC_CLOUDFLARE_WEB_ANALYTICS_TOKEN', 'NEXT_PUBLIC_SENTRY_DSN'])
    assert.equal(stepEnv(exportStep)[key], stepEnv(buildStep().body)[key], key);
  const script = runScript(exportStep);
  assert.match(
    script,
    /docker buildx build --builder web-cd --platform linux\/amd64 --provenance=false "\$\{flags\[@\]\}"/u,
  );
  assert.match(
    script,
    /--target source-maps --output "type=local,dest=\$RUNNER_TEMP\/source-maps" \.$/mu,
  );
  assert.equal(context, '.');
  assert.doesNotMatch(script, /--attest|--sbom|--push|secret/u);
  assert.match(exportStep, /^ {8}if: \$\{\{ steps\.decide\.outputs\.deploy == 'true' \}\}$/mu);
  assert.match(script, /echo 'source_maps=true' >> "\$GITHUB_OUTPUT"/u);
  const decide = list.findIndex(({ body }) => /deploy-plan\.mjs decide/u.test(body));
  const assume = list.findIndex(({ body }) => /configure-aws-credentials@/u.test(body));
  assert.ok(decide < exportIndex && exportIndex < assume);
  assert.match(
    JOBS.build,
    /^ {6}source_maps: \$\{\{ steps\.source-maps\.outputs\.source_maps \}\}$/mu,
  );
  // 실행 image(`web` 줄, target 없음 = 마지막 stage)는 runtime이고 내보내기 target은 그 앞 stage다.
  const dockerfile = read('apps/web/docker/Dockerfile');
  const stages = [...dockerfile.matchAll(/^FROM \S+ AS (\S+)$/gmu)].map((match) => match[1]);
  assert.equal(stages.at(-1), 'runtime');
  assert.ok(stages.includes('source-maps'));
});

test('the upload job runs on main only after a deploy build with source maps and reads the upload secrets only in its upload step', () => {
  const job = JOBS['upload-source-maps'];
  assert.match(job, /^ {4}needs: build$/mu);
  assert.equal(
    /^ {4}if: (.+)$/mu.exec(job)[1],
    "${{ github.ref == 'refs/heads/main' && needs.build.result == 'success' && needs.build.outputs.source_maps == 'true' }}",
  );
  assert.match(job, /^ {4}timeout-minutes: \d+$/mu);
  assert.doesNotMatch(job, /role-to-assume|id-token|aws-actions/u);
  assert.match(JOBS.deploy, /^ {4}needs: build$/mu, 'the deploy does not wait on the upload');
  assert.doesNotMatch(`${JOBS.deploy}${JOBS.tag}${JOBS.record}`, /upload-source-maps/u);
  for (const [name, other] of Object.entries(JOBS))
    if (name !== 'upload-source-maps')
      assert.doesNotMatch(other, /secrets\.SENTRY_(?:AUTH_TOKEN|ORG|WEB_PROJECT)\b/u, name);
  const list = steps(job);
  for (const step of list) {
    const upload = step.name === 'Upload the source maps to Sentry';
    assert.equal(/secrets\.SENTRY_/u.test(step.body), upload, step.name);
  }
  const upload = list.find(({ name }) => name === 'Upload the source maps to Sentry');
  assert.deepEqual(stepEnv(upload.body), {
    SENTRY_AUTH_TOKEN: '${{ secrets.SENTRY_AUTH_TOKEN }}',
    SENTRY_ORG: '${{ secrets.SENTRY_ORG }}',
    SENTRY_PROJECT: '${{ secrets.SENTRY_WEB_PROJECT }}',
    RELEASE: '${{ github.sha }}',
  });
  assert.match(
    runScript(upload.body),
    /^if \[ -z "\$SENTRY_AUTH_TOKEN" \]; then\n.*\n {2}exit 0\nfi$/mu,
  );
  assert.match(
    runScript(upload.body),
    /sourcemap upload --release "\$RELEASE" "\$RUNNER_TEMP\/source-maps"$/mu,
  );
  const download = list.find(({ body }) => /actions\/download-artifact@/u.test(body));
  assert.match(download.body, /^ {10}name: web-source-maps$/mu);
  const fetch = runScript(
    list.find(({ name }) => name === 'Fetch the lockfile version of the Sentry CLI').body,
  );
  assert.match(fetch, /pnpm-lock\.yaml/u);
  assert.match(fetch, /openssl dgst -sha512 -binary/u);
  assert.match(fetch, /= "\$integrity" \]/u);
});

// Auth 합성 계정 smoke(auth e2e verification D-AEV3, VO-13): 외부 smoke action의 Auth 단계는 같은 composite step 안에서 host
// smoke 다음에 돌고 자기 continue-on-error가 없다. 그래서 Auth 실패가 caller step(id smoke)의 실패가 되어 위 되돌림·실패 step으로
// 이어진다. Auth 단계는 새 배포(deploy)에서만 label을 받고 rollback·maintenance에서는 label이 비어 돌지 않는다.
test('the Auth smoke runs inside the recovering smoke step only for a deploy and reads its own smoke account', () => {
  const caller = /^ {6}- name: Smoke the public host from outside\n((?: {8}.*\n)+)/mu.exec(
    read('.github/workflows/web-cd.yml'),
  )?.[1];
  assert.ok(caller, 'the smoke caller step exists');
  assert.match(caller, /^ {8}id: smoke$/mu);
  assert.match(caller, /^ {8}continue-on-error: true$/mu);
  assert.match(caller, /^ {8}uses: \.\/\.github\/actions\/cd-external-smoke$/mu);
  const given = (name) => new RegExp(`^ {10}${name}: (.+)$`, 'mu').exec(caller)?.[1];
  assert.equal(given('auth-email'), '${{ secrets.DORMDURI_AUTH_SMOKE_WEB_EMAIL }}');
  assert.equal(given('auth-password'), '${{ secrets.DORMDURI_AUTH_SMOKE_WEB_PASSWORD }}');
  const labelFor = (action) =>
    evaluate(given('auth-label'), { steps: { request: { outputs: { action } } } });
  assert.equal(labelFor('deploy'), 'Web CD Auth 단계');
  // 표가 연 화면의 닫힌 응답은 이 commit의 ingress를 올린 build 경로에서만 실패다(옛 쌍을 올리는 dispatch는 건너뛴다).
  const closedFor = (build) => evaluate(given('ops-closed'), { inputs: { build } });
  assert.equal(closedFor(true), 'fail');
  assert.equal(closedFor(false), 'skip');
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
