// 상위 배포 workflow(.github/workflows/deploy.yml)와 그것이 부르는 CD 셋의 결정적 검사(저장소 구조 계획 Phase S5b, Owner S5-Q1).
// 실제 GitHub 동작(호출된 job의 OIDC claim, 건너뛴 deploy job의 승인 요청 없음, 두 진입점의 host group 대기)은 승격 뒤 첫
// 실행이 확인하고, 여기서는 글과 식을 본다: 서비스별 environment 승인·배포 role은 CD에 그대로 있고(상위 workflow는
// environment를 갖지 않고 배포 role secret은 이름으로만 넘김), api(migrate → rollout) → backoffice → web 순서, 호출된 CD는
// build 경로를 타고 CD 자체 dispatch는 계획 없이 build를 건너뜀, 두 진입점 모두 실행 전체가 host group 하나에 묶임, rollback
// 단계가 그대로임.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'vitest';
import { fileURLToPath } from 'node:url';

import {
  evaluate,
  jobs,
  permissions,
  readWorkflow,
  steps,
} from '../../user-host/scripts/cd-workflow-text.mjs';
import { DEPLOY_WORKFLOW, ORDER, SERVICES } from './deploy-plan.mjs';

const repoRoot = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const upper = readFileSync(resolve(repoRoot, DEPLOY_WORKFLOW), 'utf8');
const UPPER = jobs(upper);
const CD = Object.fromEntries(
  ORDER.map((name) => [name, readWorkflow(repoRoot, SERVICES[name].workflow)]),
);
const CD_JOBS = Object.fromEntries(ORDER.map((name) => [name, jobs(CD[name])]));

// 서비스마다 environment(승인), 배포 role secret(environment secret, 상위 workflow가 이름으로 넘김), publish role secret
// (repository secret, 상위 workflow가 넘김), host group. 바꾸면 멈추는 값이다(environment 이름·보호 규칙, 배포 role 분리).
// `upload`는 승인자 없는 Sentry 업로드 전용 environment(sentry-upload)의 secret이고 그 CD의 upload job만 읽는다(Phase D8).
// 백오피스에는 Sentry 값을 넘기지 않는다(Owner DR-Q2). `authSmoke`는 deploy environment의 Auth 합성 계정 secret이고 그 CD deploy
// job의 외부 smoke Auth 단계만 읽는다(auth e2e verification D-AEV3). 백오피스에는 넘기지 않는다.
const SERVICE = {
  api: {
    environment: 'production-api',
    deploySecret: 'AWS_API_DEPLOY_ROLE_ARN',
    passed: ['AWS_API_PUBLISH_ROLE_ARN'],
    upload: ['SENTRY_AUTH_TOKEN', 'SENTRY_ORG', 'SENTRY_API_PROJECT'],
    authSmoke: ['DORMDURI_AUTH_SMOKE_API_EMAIL', 'DORMDURI_AUTH_SMOKE_API_PASSWORD'],
    group: 'user-host-production',
  },
  backoffice: {
    environment: 'production-backoffice',
    deploySecret: 'AWS_BACKOFFICE_DEPLOY_ROLE_ARN',
    passed: ['AWS_BACKOFFICE_PUBLISH_ROLE_ARN'],
    upload: [],
    authSmoke: [],
    group: 'backoffice-host-production',
  },
  web: {
    environment: 'production',
    deploySecret: 'AWS_DEPLOY_ROLE_ARN',
    passed: ['AWS_PUBLISH_ROLE_ARN', 'CLOUDFLARE_WEB_ANALYTICS_TOKEN', 'SENTRY_WEB_DSN'],
    upload: ['SENTRY_AUTH_TOKEN', 'SENTRY_ORG', 'SENTRY_WEB_PROJECT'],
    authSmoke: ['DORMDURI_AUTH_SMOKE_WEB_EMAIL', 'DORMDURI_AUTH_SMOKE_WEB_PASSWORD'],
    group: 'user-host-production',
  },
};

const condition = (job) => /^ {4}if: (.+)$/mu.exec(job)?.[1];
// job `if`에 상태 함수가 없으면 GitHub이 `success() &&`를 붙인다. status는 needs job 결과의 묶음(success·failure·skipped·cancelled).
const runs = (job, context) => {
  const expression = (condition(job) ?? '${{ true }}').replace(/^\$\{\{\s*|\s*\}\}$/gu, '');
  const full = /\b(?:success|failure|cancelled|always)\(/u.test(expression)
    ? expression
    : `success() && (${expression})`;
  return evaluate(full, context) === true;
};
const callJob = (name) => UPPER[name];
// job 안에서 조건에 맞는 첫 step의 글. 없으면 그 step이 빠졌다는 단언으로 실패한다.
const stepBody = (job, match, label) => {
  const found = steps(job).find(match);
  assert.ok(found, `missing step: ${label}`);
  return found.body;
};
const sorted = (values) => [...values].sort();

test('the upper workflow takes main pushes on the deploy input union and a main-only plan or forced deploy dispatch', () => {
  assert.match(upper, /^on:\n {2}push:\n {4}branches: \[main\]\n/mu);
  assert.deepEqual(
    [...upper.matchAll(/^ {2}([a-z_]+):$/gmu)]
      .map((match) => match[1])
      .filter((name) => !Object.keys(UPPER).includes(name)),
    ['push', 'workflow_dispatch', 'run'],
    'no trigger other than push and workflow_dispatch',
  );
  assert.match(upper, /^ {6}mode:\n(?: {8}.+\n)*? {8}options: \[plan, deploy\]$/mu);
  assert.match(callJob('plan'), /^ {4}if: \$\{\{ github\.ref == 'refs\/heads\/main' \}\}$/mu);
  assert.match(callJob('plan'), /fetch-depth: 0/u);
  assert.deepEqual(Object.keys(UPPER), ['plan', ...ORDER]);
});

// RED 3a·3b: 승인(environment)과 배포 role은 CD deploy job에만 있고, 상위 workflow는 CD마다 그 CD의 repository secret(publish role,
// web-cd는 Web Analytics token도)과 그 CD의 배포 role secret만 이름으로 넘긴다. 배포 role secret은 environment secret이라 호출
// job(environment 없음)에서는 값이 없지만, 이름으로 넘긴 secret은 호출된 workflow에서 environment를 가진 job이 그 environment의
// 값으로 받는다. 넘기지 않으면 호출된 workflow에서 빈 문자열이 되고 run은 오류를 내지 않는다(GitHub Reuse workflows). 그래서 CD는
// 그 secret을 `required: true`로 선언해 호출이 그 secret을 넘겨야 한다고 정한다(2026-12-03 첫 상위 배포 run의 deploy job이 빈
// role ARN으로 멈춤, #1094). 이 선언은 넘김만 보고 값이 비었는지는 보지 않으므로(workflow syntax의
// on.workflow_call.secrets.<secret_id>.required, 같은 날 재승격 run 관측) 이 test가 이름으로 넘기는지를 직접 본다.
test('approval and deploy roles stay in each CD and the upper workflow passes each CD only its own publish, deploy role and Sentry upload secrets', () => {
  assert.doesNotMatch(upper, /environment:/u, 'the upper workflow holds no environment');
  assert.doesNotMatch(upper, /secrets: inherit/u);
  assert.match(upper, /^permissions:\n {2}contents: read\n\n/mu);
  assert.deepEqual(permissions(callJob('plan')), { contents: 'read' });
  for (const name of ORDER) {
    const { environment, deploySecret, upload, authSmoke } = SERVICE[name];
    const passed = [...SERVICE[name].passed, ...upload, ...authSmoke];
    const job = callJob(name);
    assert.match(
      job,
      new RegExp(`^ {4}uses: \\./${SERVICES[name].workflow.replaceAll('.', '\\.')}$`, 'mu'),
    );
    assert.deepEqual(permissions(job), {
      contents: 'write',
      'id-token': 'write',
      attestations: 'write',
    });
    const given = [...job.matchAll(/^ {6}([A-Z_]+): \$\{\{ secrets\.([A-Z_]+) \}\}$/gmu)];
    assert.deepEqual(
      sorted(given.map((match) => match[1])),
      sorted([...passed, deploySecret]),
      name,
    );
    for (const [, key, value] of given) assert.equal(key, value, name);
    const declared = /^ {4}secrets:\n((?: {6}.+\n)+)/mu.exec(CD[name])?.[1] ?? '';
    assert.deepEqual(
      sorted([...declared.matchAll(/^ {6}([A-Z_]+):$/gmu)].map((match) => match[1])),
      sorted([...passed, deploySecret]),
      `${name} declares the secrets the upper workflow passes`,
    );
    assert.match(
      declared,
      new RegExp(`^ {6}${deploySecret}:\\n {8}required: true$`, 'mu'),
      `${name} requires its deploy role secret from the caller`,
    );
    const used = new Set([...CD[name].matchAll(/secrets\.([A-Z_]+)/gu)].map((match) => match[1]));
    assert.deepEqual(
      sorted(used),
      sorted([deploySecret, ...passed]),
      `${name} uses only its own secrets`,
    );
    const deploy = CD_JOBS[name].deploy;
    assert.match(deploy, new RegExp(`^ {4}environment: ${environment}$`, 'mu'), name);
    assert.match(deploy, new RegExp(`secrets\\.${deploySecret}\\b`, 'u'), name);
    for (const [job, text] of Object.entries(CD_JOBS[name])) {
      if (job === 'upload-source-maps') {
        assert.match(text, /^ {4}environment: sentry-upload$/mu, name);
        assert.doesNotMatch(text, /_ROLE_ARN/u, `${name} ${job}`);
        continue;
      }
      if (job !== 'deploy')
        assert.doesNotMatch(text, /environment:|_DEPLOY_ROLE_ARN/u, `${name} ${job}`);
      for (const secret of upload)
        assert.doesNotMatch(text, new RegExp(`secrets\\.${secret}\\b`, 'u'), `${name} ${job}`);
      for (const secret of authSmoke)
        assert.equal(
          new RegExp(`secrets\\.${secret}\\b`, 'u').test(text),
          job === 'deploy',
          `${name} ${job} ${secret}`,
        );
    }
    assert.equal('upload-source-maps' in CD_JOBS[name], upload.length > 0, name);
  }
});

// RED 3c: backoffice는 api 뒤(같은 run api가 실패·거절·건너뜀이어도 돌고 schema gate가 정함), web은 api·backoffice 뒤에 그
// 결과와 상관없이 돈다. plan이 부르지 않은 서비스는 돌지 않는다.
test('the call order is api, then backoffice, then web, and a failed or skipped earlier service does not stop the later ones', () => {
  assert.match(callJob('api'), /^ {4}needs: plan$/mu);
  assert.match(callJob('backoffice'), /^ {4}needs: \[plan, api\]$/mu);
  assert.match(callJob('web'), /^ {4}needs: \[plan, api, backoffice\]$/mu);
  const plan = (called) => ({
    needs: {
      plan: {
        result: 'success',
        outputs: Object.fromEntries(ORDER.map((name) => [name, String(called.includes(name))])),
      },
    },
  });
  for (const status of ['success', 'failure', 'skipped']) {
    assert.equal(runs(callJob('backoffice'), { ...plan(ORDER), status }), true, `api ${status}`);
    assert.equal(runs(callJob('web'), { ...plan(ORDER), status }), true, `earlier ${status}`);
  }
  assert.equal(runs(callJob('api'), plan(['web'])), false);
  assert.equal(runs(callJob('backoffice'), { ...plan(['web']), status: 'skipped' }), false);
  assert.equal(runs(callJob('web'), { ...plan(['api']), status: 'success' }), false);
  for (const name of ORDER)
    assert.equal(
      runs(callJob(name), { ...plan(ORDER), status: 'cancelled' }),
      false,
      `${name} stops when the run is cancelled`,
    );
  // 호출하는 job은 CD를 build 경로로 부르고 강제 배포 여부만 plan에서 받는다.
  for (const name of ORDER) {
    assert.match(callJob(name), /^ {6}build: true$/mu, name);
    assert.match(
      callJob(name),
      new RegExp(
        `^ {6}force: \\$\\{\\{ needs\\.plan\\.outputs\\.${name}_force == 'true' \\}\\}$`,
        'mu',
      ),
    );
  }
  const outputs = new Set(
    [...callJob('plan').matchAll(/^ {6}([a-z_]+): \$\{\{ steps\.plan\./gmu)].map((m) => m[1]),
  );
  for (const name of ORDER)
    for (const key of [name, `${name}_force`]) assert.ok(outputs.has(key), key);
});

// RED 8: 호출된 CD는 caller의 event를 물려받는다. 상위 workflow의 push 호출과 workflow_dispatch 강제 배포 호출은 build 경로를
// 타고, CD 자체 dispatch(rollback 등)는 build·schema를 건너뛰고 기록된 묶음으로 바로 deploy job에 간다.
const CALLED_PUSH = {
  github: { event_name: 'push', ref: 'refs/heads/main', run_id: '41' },
  inputs: { build: true, force: false },
};
const CALLED_FORCE = {
  github: { event_name: 'workflow_dispatch', ref: 'refs/heads/main', run_id: '42' },
  inputs: { build: true, force: true },
};
const UPPER_PUSH = { github: { event_name: 'push', ref: 'refs/heads/main', run_id: '51' } };
const UPPER_FORCE = {
  github: { event_name: 'workflow_dispatch', ref: 'refs/heads/main', run_id: '52' },
  inputs: { mode: 'deploy', services: 'web' },
};
const UPPER_PLAN = {
  github: { event_name: 'workflow_dispatch', ref: 'refs/heads/main', run_id: '53' },
  inputs: { mode: 'plan', services: '' },
};
const DIRECT = {
  github: { event_name: 'workflow_dispatch', ref: 'refs/heads/main', run_id: '43' },
  inputs: { action: 'rollback' },
};
const withBuild = (context, result, deploy, schema = 'success') => ({
  ...context,
  status:
    result === 'success' && schema === 'success'
      ? 'success'
      : result === 'skipped'
        ? 'skipped'
        : 'failure',
  needs: { build: { result, outputs: { deploy } }, schema: { result: schema } },
});

test('a called CD takes the build path on both upper triggers and a direct CD dispatch skips the build', () => {
  for (const name of ORDER) {
    const job = CD_JOBS[name];
    for (const context of [CALLED_PUSH, CALLED_FORCE]) {
      assert.equal(
        runs(job.build, context),
        true,
        `${name} builds on ${context.github.event_name}`,
      );
      assert.equal(runs(job.deploy, withBuild(context, 'success', 'true')), true, name);
      assert.equal(
        runs(job.deploy, withBuild(context, 'success', 'false')),
        false,
        `${name} skips when the runtime is the same`,
      );
      assert.equal(
        runs(job.deploy, withBuild(context, 'failure', '')),
        false,
        `${name} stops when the build failed`,
      );
      const attest = stepBody(
        job.deploy,
        ({ body }) => /actions\/attest@/u.test(body),
        `${name} attest`,
      );
      assert.equal(evaluate(/if: (.+)/u.exec(attest)[1], context), true);
      const tags = stepBody(
        job.deploy,
        ({ name: step }) => step === 'Name the deploy tags',
        `${name} deploy tags`,
      );
      assert.equal(evaluate(/EXECUTION_PATH: (.+)/u.exec(tags)[1], context), 'build');
    }
    assert.equal(runs(job.build, DIRECT), false, `${name} direct dispatch skips the build`);
    assert.equal(runs(job.deploy, withBuild(DIRECT, 'skipped', '')), true, name);
    const tags = stepBody(
      job.deploy,
      ({ name: step }) => step === 'Name the deploy tags',
      `${name} deploy tags`,
    );
    assert.equal(evaluate(/EXECUTION_PATH: (.+)/u.exec(tags)[1], DIRECT), 'dispatch');
    assert.equal(
      runs(job.deploy, {
        ...withBuild(DIRECT, 'skipped', ''),
        github: { ...DIRECT.github, ref: 'refs/heads/dev' },
      }),
      false,
    );
    const decide = stepBody(
      job.build,
      ({ name: step }) => step === 'Decide the deploy from the runtime manifests',
      `${name} decide`,
    );
    assert.match(decide, new RegExp(`deploy-plan\\.mjs decide --service=${name} `, 'u'));
    assert.match(job.build, /^ {6}deploy: \$\{\{ steps\.decide\.outputs\.deploy \}\}$/mu);
  }
  const schema = CD_JOBS.backoffice.schema;
  assert.equal(runs(schema, withBuild(CALLED_PUSH, 'success', 'true')), true);
  assert.equal(
    runs(schema, withBuild(CALLED_PUSH, 'success', 'false')),
    false,
    'no gate for a skipped deploy',
  );
  assert.equal(runs(schema, withBuild(DIRECT, 'skipped', '')), false);
  assert.equal(
    runs(CD_JOBS.backoffice.deploy, withBuild(CALLED_PUSH, 'success', 'true', 'failure')),
    false,
    'the schema gate must pass on the build path',
  );
});

// RED 11: 두 진입점 모두 실행 전체(build·deploy·tag·record)가 한 host group에 묶인다. 상위 workflow는 CD를 부르는 job에 host
// group을 두고, CD의 workflow 단위 group은 직접 dispatch에서만 host group이다(호출될 때 같은 group을 두 겹으로 잡지 않게).
test('every run of a CD holds its host group, from a direct dispatch or from the calling job, and nothing cancels a running deploy', () => {
  const workflowGroup = /^concurrency:\n {2}group: (.+)\n {2}cancel-in-progress: false$/mu;
  // 상위 workflow: push와 강제 배포는 한 group에 서고(대기 실행은 더 새 실행으로 바뀜), CD를 부르지 않는 계획만 보기는 run마다
  // 따로인 group이라 대기 중인 배포 실행을 바꾸지 않는다. 어느 쪽도 host group이 아니다.
  const upperGroup = workflowGroup.exec(upper)?.[1];
  assert.ok(upperGroup, 'the upper workflow keeps a workflow-level group');
  const deployGroup = evaluate(upperGroup, UPPER_PUSH);
  assert.equal(
    evaluate(upperGroup, UPPER_FORCE),
    deployGroup,
    'push and forced deploy share one group',
  );
  const planGroups = [
    UPPER_PLAN,
    { ...UPPER_PLAN, github: { ...UPPER_PLAN.github, run_id: '54' } },
  ].map((context) => evaluate(upperGroup, context));
  assert.ok(
    !planGroups.includes(deployGroup),
    'a plan-only dispatch does not queue in the deploy group',
  );
  assert.notEqual(planGroups[0], planGroups[1], 'plan-only dispatches do not replace each other');
  for (const value of [deployGroup, ...planGroups])
    assert.ok(typeof value === 'string' && value && !/host-production/u.test(value), value);
  assert.doesNotMatch(upper, /cancel-in-progress: true/u);
  for (const name of ORDER) {
    const { group } = SERVICE[name];
    assert.match(
      callJob(name),
      new RegExp(`^ {4}concurrency:\\n {6}group: ${group}\\n {6}cancel-in-progress: false$`, 'mu'),
      name,
    );
    const own = workflowGroup.exec(CD[name])?.[1];
    assert.ok(own, `${name} keeps a workflow-level group`);
    assert.equal(evaluate(own, DIRECT), group, `${name} direct dispatch`);
    for (const context of [CALLED_PUSH, CALLED_FORCE])
      assert.ok(!/host-production/u.test(evaluate(own, context)), `${name} called run`);
    assert.doesNotMatch(
      Object.values(CD_JOBS[name]).join('\n'),
      /concurrency:/u,
      `${name} has no job-level group`,
    );
    assert.doesNotMatch(CD[name], /cancel-in-progress: true/u);
  }
});

// RED 3d: rollback 단계는 그대로다. CD 자체 dispatch가 deploy·rollback·maintenance를 받고, 외부 smoke가 있는 api·web은 실패 뒤
// 되돌린다(백오피스는 host 안 smoke가 host에서 되돌린다).
test('each CD keeps its dispatch deploy, rollback and maintenance and the user host CDs keep the recovery after a failed smoke', () => {
  for (const name of ORDER) {
    assert.match(
      CD[name],
      /^ {2}workflow_dispatch:\n {4}inputs:\n {6}action:\n(?: {8}.+\n)*? {8}options: \[deploy, rollback, maintenance\]$/mu,
      name,
    );
  }
  for (const name of ['api', 'web']) {
    const list = steps(CD_JOBS[name].deploy);
    const recover = list.find(({ body }) =>
      /recovered: rolled back to the previous bundle/u.test(body),
    );
    assert.ok(recover, `${name} recovers after a failed external smoke`);
    assert.match(
      recover.body,
      /if: \$\{\{ steps\.smoke\.outcome == 'failure' && steps\.request\.outputs\.action == 'deploy' \}\}/u,
    );
  }
});

// 배포 판정은 build·scan 뒤, publish role·push 앞이다. 건너뛰는 실행은 credential을 받지 않고 `sha-<commit>` tag를 쓰지 않아,
// 같은 commit의 뒤 강제 배포나 재실행이 tag immutability에 걸리지 않는다.
test('a skipped deploy takes no publish credential and pushes nothing', () => {
  for (const name of ORDER) {
    const list = steps(CD_JOBS[name].build);
    const at = (pattern) => list.findIndex(({ body }) => pattern.test(body));
    const decide = at(/deploy-plan\.mjs decide/u);
    assert.ok(at(/image-secret-scan\.mjs/u) < decide, `${name} decides after the scan`);
    const credential = list.filter(({ body }) =>
      /aws-actions\/configure-aws-credentials|amazon-ecr-login|skopeo copy|::add-mask::/u.test(
        body,
      ),
    );
    assert.ok(credential.length >= 3, name);
    for (const step of credential) {
      assert.ok(list.indexOf(step) > decide, `${name}: ${step.name} runs after the decision`);
      assert.match(
        step.body,
        /^ {8}if: \$\{\{ steps\.decide\.outputs\.deploy == 'true' \}\}$/mu,
        `${name}: ${step.name}`,
      );
    }
  }
});
