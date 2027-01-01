import assert from 'node:assert/strict';
import { test } from 'vitest';

import {
  API_DEPLOY_PATH_CASES,
  API_GUARD_CASES,
  API_ROLLOUT_CASES,
  DEPLOY_PATH_CASES,
  DOCUMENT_GUARD_CASES,
  HOST_TOOLS_CASES,
  judgeApiDeployPathOutput,
  judgeApiGuardOutput,
  judgeApiRolloutOutput,
  judgeDeployPathOutput,
  judgeGuardOutput,
  judgeHostToolsOutput,
  judgeSesCredentialsOutput,
  judgeSyntheticAccountOutput,
  judgeWebRolloutOutput,
  parseCaseLines,
  SES_CREDENTIALS_CASES,
  SYNTHETIC_ACCOUNT_CASES,
  WEB_ROLLOUT_CASES,
} from './ssm-document-runtime.mjs';

// The harness prints `case=<name> <key>=<value> ... out=<last RESULT line>`; a RESULT line from `say` starts with a UTC time.
const passingOutput = (cases) =>
  cases
    .map(({ name, result, ...fields }) => {
      const pairs = Object.entries(fields).map(([key, value]) => `${key}=${value}`);
      const out = result.startsWith('RESULT=failed') ? `2026-11-03T00:00:00Z ${result}` : result;
      return `case=${name} ${pairs.join(' ')} extra=ignored out=${out} web=sha256:x`;
    })
    .join('\n');

const assertCaught = (judge, passing, cases) => {
  for (const [change, expected] of cases) {
    const problems = judge(change(passing));
    assert.ok(
      problems.some((problem) => expected.test(problem)),
      `${expected}: ${problems.join(' | ')}`,
    );
  }
};

test('the case line parser keeps every field and strips the RESULT time', () => {
  const results = parseCaseLines(
    'noise\ncase=a exit=1 current=2 out=2026-11-03T00:00:00Z RESULT=failed action=deploy reason=x',
  );
  assert.deepEqual(results.get('a'), {
    exit: '1',
    current: '2',
    result: 'RESULT=failed action=deploy reason=x',
  });
  assert.equal(results.size, 1);
});

test('each judgment accepts the expected exit codes, RESULT lines and host state', () => {
  for (const [judge, cases] of [
    [judgeGuardOutput, DOCUMENT_GUARD_CASES],
    [judgeDeployPathOutput, DEPLOY_PATH_CASES],
    [judgeApiGuardOutput, API_GUARD_CASES],
    [judgeApiDeployPathOutput, API_DEPLOY_PATH_CASES],
    [judgeApiRolloutOutput, API_ROLLOUT_CASES],
    [judgeSyntheticAccountOutput, SYNTHETIC_ACCOUNT_CASES],
    [judgeHostToolsOutput, HOST_TOOLS_CASES],
  ]) {
    assert.deepEqual(judge(passingOutput(cases)), []);
  }
});

test('the web guard judgment fails closed on a missing case, a different exit or an early release write', () => {
  assertCaught(judgeGuardOutput, passingOutput(DOCUMENT_GUARD_CASES), [
    [(out) => out.replace(/^case=locked.*$/mu, ''), /locked: no result/u],
    [(out) => out.replace('case=locked exit=75', 'case=locked exit=1'), /locked: exit 1 != 75/u],
    [
      (out) => out.replace('reason=action', 'reason=digest'),
      /action: "RESULT=rejected reason=digest[^"]*" does not start with/u,
    ],
    // A longer reason is a different reason, not a match by prefix.
    [
      (out) => out.replace('reason=tls-missing', 'reason=tls-missing-key'),
      /tls-missing: .* does not start with/u,
    ],
    [(out) => out.replace('written=no', 'written=yes'), /release-before-tls: written yes != no/u],
  ]);
});

test('the web deploy path judgment fails closed on a lost rollback, a lost adoption or an API service call', () => {
  assertCaught(judgeDeployPathOutput, passingOutput(DEPLOY_PATH_CASES), [
    [
      (out) => out.replace(/^case=smoke-failure-rolls-back.*$/mu, ''),
      /smoke-failure-rolls-back: no result/u,
    ],
    [
      (out) =>
        out.replace('case=start-failure-rolls-back exit=1', 'case=start-failure-rolls-back exit=0'),
      /start-failure-rolls-back: exit 0 != 1/u,
    ],
    [
      (out) => out.replace(/(case=smoke-failure-rolls-back .*?)current=2/u, '$1current=4'),
      /smoke-failure-rolls-back: current 4 != 2/u,
    ],
    [
      (out) => out.replace(/(case=second-deploy .*?)previous=1/u, '$1previous=none'),
      /second-deploy: previous none != 1/u,
    ],
    [
      (out) =>
        out.replace(/(case=first-deploy-failure-enters-maintenance .*?)flag=yes/u, '$1flag=no'),
      /first-deploy-failure-enters-maintenance: flag no != yes/u,
    ],
    [
      (out) => out.replace('reason=previous-mismatch', 'reason=pull'),
      /rollback-mismatch: .* does not start with/u,
    ],
    [
      (out) => out.replace(/(case=legacy-adopt-deploy .*?)pfrag=legacy/u, '$1pfrag=none'),
      /legacy-adopt-deploy: pfrag none != legacy/u,
    ],
    [
      (out) => out.replace(/(case=legacy-rollback .*?)cfrag=legacy/u, '$1cfrag=release'),
      /legacy-rollback: cfrag release != legacy/u,
    ],
    [
      (out) => out.replace(/(case=with-api-current .*?)apisvc=no/u, '$1apisvc=yes'),
      /with-api-current: apisvc yes != no/u,
    ],
    [
      (out) => out.replace(/(case=network-mismatch .*?)composed=no/u, '$1composed=yes'),
      /network-mismatch: composed yes != no/u,
    ],
  ]);
});

test('the API guard judgment fails closed when Secrets Manager or AWS is reached before a guard', () => {
  assertCaught(judgeApiGuardOutput, passingOutput(API_GUARD_CASES), [
    [
      (out) => out.replace(/(case=web-record-legacy .*?)aws=no/u, '$1aws=yes'),
      /web-record-legacy: aws yes != no/u,
    ],
    [(out) => out.replace(/^case=web-maintenance.*$/mu, ''), /web-maintenance: no result/u],
  ]);
});

test('the API deploy path judgment fails closed on a rollout after a failed step, a kept secret or a leaked value', () => {
  assertCaught(judgeApiDeployPathOutput, passingOutput(API_DEPLOY_PATH_CASES), [
    [
      (out) =>
        out.replace(/(case=outbox-rows-stop-before-rollout .*?)stopped=no/u, '$1stopped=yes'),
      /outbox-rows-stop-before-rollout: stopped yes != no/u,
    ],
    [
      (out) => out.replace(/(case=outbox-rows-stop-before-rollout .*?)running=1/u, '$1running=2'),
      /outbox-rows-stop-before-rollout: running 2 != 1/u,
    ],
    [
      (out) =>
        out.replace(
          /(case=secret-mode-violation-stops-before-migrate .*?)steps=none/u,
          '$1steps=migrate',
        ),
      /secret-mode-violation-stops-before-migrate: steps migrate != none/u,
    ],
    [
      (out) => out.replace(/(case=migration-secret-failure .*?)migratedir=0/u, '$1migratedir=1'),
      /migration-secret-failure: migratedir 1 != 0/u,
    ],
    [
      (out) => out.replace(/(case=secret-fetch-failure .*?)secrets=1/u, '$1secrets=2'),
      /secret-fetch-failure: secrets 2 != 1/u,
    ],
    [
      (out) =>
        out.replace(
          /(case=first-deploy .*?)steps=migrate,reference,grant,smoke,outbox/u,
          '$1steps=migrate,reference,grant,smoke',
        ),
      /first-deploy: steps migrate,reference,grant,smoke != migrate,reference,grant,smoke,outbox/u,
    ],
    [
      (out) =>
        out.replace(
          /(case=rollback .*?)steps=none/u,
          '$1steps=migrate,reference,grant,smoke,outbox',
        ),
      /rollback: steps .* != none/u,
    ],
    [(out) => out.replace(/(case=rollback .*?)cfrag=1/u, '$1cfrag=3'), /rollback: cfrag 3 != 1/u],
    [
      (out) => out.replace(/(case=rollback-signup-gate-missing .*?)fetched=no/u, '$1fetched=yes'),
      /rollback-signup-gate-missing: fetched yes != no/u,
    ],
    [
      (out) => out.replace('found=no', 'found=yes'),
      /secret-values-stay-off-output: found yes != no/u,
    ],
  ]);
});

test('the synthetic account judgment fails closed on a one-off before a guard, a lost refusal reason or a leaked address', () => {
  assertCaught(judgeSyntheticAccountOutput, passingOutput(SYNTHETIC_ACCOUNT_CASES), [
    [
      (out) => out.replace(/(case=hash-newline .*?)docker=no/u, '$1docker=yes'),
      /hash-newline: docker yes != no/u,
    ],
    [
      (out) => out.replace(/(case=no-current .*?)docker=no/u, '$1docker=yes'),
      /no-current: docker yes != no/u,
    ],
    [
      (out) => out.replace(/(case=reset .*?)args=reset/u, '$1args=other'),
      /reset: args other != reset/u,
    ],
    [
      (out) => out.replace(/(case=created .*?)event=yes/u, '$1event=no'),
      /created: event no != yes/u,
    ],
    [
      (out) => out.replace('reason=refused-EMAIL_TAKEN', 'reason=refused-unknown'),
      /refused: .* does not start with/u,
    ],
    [
      (out) => out.replace('case=app-input exit=64', 'case=app-input exit=1'),
      /app-input: exit 1 != 64/u,
    ],
    [(out) => out.replace('email=no', 'email=yes'), /synthetic-leak: email yes != no/u],
    [(out) => out.replace(/^case=locked.*$/mu, ''), /locked: no result/u],
  ]);
});

// SES 발신 credential 갱신 document와 API 배포 document의 메일 확인·outbox 단계 판정도 빠진 case·다른 결과를 놓치지 않는다.
test('the SES credential and mail stage judgments fail closed on a lost file, an enabled timer after a failure or a skipped check', () => {
  assert.deepEqual(judgeSesCredentialsOutput(passingOutput(SES_CREDENTIALS_CASES)), []);
  assertCaught(judgeSesCredentialsOutput, passingOutput(SES_CREDENTIALS_CASES), [
    [
      (out) => out.replace(/(case=installed .*?)file=ok/u, '$1file=bad'),
      /installed: file bad != ok/u,
    ],
    [
      (out) => out.replace(/(case=assume-failure-keeps-file .*?)timer=no/u, '$1timer=yes'),
      /assume-failure-keeps-file: timer yes != no/u,
    ],
    [(out) => out.replace('kept=yes', 'kept=no'), /failure-keeps-current: kept no != yes/u],
    [
      (out) => out.replace(/found=no/u, 'found=yes'),
      /ses-credential-values-stay-off-output: found yes != no/u,
    ],
    [(out) => out.replace(/^case=locked.*$/mu, ''), /locked: no result/u],
  ]);
  assertCaught(judgeApiDeployPathOutput, passingOutput(API_DEPLOY_PATH_CASES), [
    [
      (out) => out.replace(/(case=mail-closed-stage .*?)stage=closed/u, '$1stage=open'),
      /mail-closed-stage: stage open != closed/u,
    ],
    [
      (out) => out.replace(/(case=mail-closed-stage .*?)since=web-record/u, '$1since=other'),
      /mail-closed-stage: since other != web-record/u,
    ],
    [
      (out) =>
        out.replace(
          /(case=mail-config-failure-stops-before-migrate .*?)steps=none/u,
          '$1steps=migrate',
        ),
      /mail-config-failure-stops-before-migrate: steps migrate != none/u,
    ],
    [
      (out) => out.replace(/(case=mail-open-stage .*?)mailcfg=ok/u, '$1mailcfg=summary'),
      /mail-open-stage: mailcfg summary != ok/u,
    ],
    [
      (out) =>
        out.replace(/(case=rollback-skips-mail-checks .*?)preflight=none/u, '$1preflight=ok'),
      /rollback-skips-mail-checks: preflight ok != none/u,
    ],
  ]);
});

// Auth 닫힌 시각 기록, host 도구 판 대조, aws 오류 줄 판정도 밀린 시각·지나간 거부·새는 원문을 놓치지 않는다.
test('the Auth closing time, host tools and aws error judgments fail closed on a moved time, a skipped refusal or a leaked ARN', () => {
  assertCaught(judgeDeployPathOutput, passingOutput(DEPLOY_PATH_CASES), [
    [
      (out) =>
        out.replace(/(case=auth-closed-redeploy-keeps-time .*?)closed=same/u, '$1closed=now'),
      /auth-closed-redeploy-keeps-time: closed now != same/u,
    ],
    [
      (out) => out.replace(/(case=auth-open-clears-time .*?)closed=none/u, '$1closed=same'),
      /auth-open-clears-time: closed same != none/u,
    ],
    [(out) => out.replace('arn=no', 'arn=yes'), /aws-errors-keep-names-only: arn yes != no/u],
  ]);
  assertCaught(judgeApiGuardOutput, passingOutput(API_GUARD_CASES), [
    [
      (out) => out.replace(/(case=host-tools-missing .*?)aws=no/u, '$1aws=yes'),
      /host-tools-missing: aws yes != no/u,
    ],
  ]);
  assertCaught(judgeApiDeployPathOutput, passingOutput(API_DEPLOY_PATH_CASES), [
    [
      (out) =>
        out.replace(
          /(case=mail-closed-stage-recorded-time .*?)since=closed-record/u,
          '$1since=web-record',
        ),
      /mail-closed-stage-recorded-time: since web-record != closed-record/u,
    ],
    [
      (out) =>
        out.replace(/(case=host-tools-mismatch-blocks-deploy .*?)fetched=no/u, '$1fetched=yes'),
      /host-tools-mismatch-blocks-deploy: fetched yes != no/u,
    ],
  ]);
  assertCaught(judgeSesCredentialsOutput, passingOutput(SES_CREDENTIALS_CASES), [
    [(out) => out.replace('boot=yes', 'boot=no'), /installed: boot no != yes/u],
  ]);
  assertCaught(judgeHostToolsOutput, passingOutput(HOST_TOOLS_CASES), [
    [
      (out) => out.replace(/(case=digest-mismatch-keeps-files .*?)files=ok/u, '$1files=bad'),
      /digest-mismatch-keeps-files: files bad != ok/u,
    ],
    [(out) => out.replace(/^case=locked.*$/mu, ''), /locked: no result/u],
  ]);
});

test('the API rollout judgment fails closed on a gap, a lost old API, a skipped hand-over or a reused container', () => {
  assertCaught(judgeApiRolloutOutput, passingOutput(API_ROLLOUT_CASES), [
    [
      (out) => out.replace(/(case=rolling-deploy .*?)gap=no/u, '$1gap=yes'),
      /rolling-deploy: gap yes != no/u,
    ],
    [
      (out) => out.replace(/(case=hand-over-fails .*?)kept=yes/u, '$1kept=no'),
      /hand-over-fails: kept no != yes/u,
    ],
    [
      (out) => out.replace(/(case=rolling-deploy .*?)signal:1,held:2,/u, '$1'),
      /rolling-deploy: events /u,
    ],
    [
      (out) => out.replace(/(case=same-bundle-again .*?)running=3/u, '$1running=2'),
      /same-bundle-again: running 2 != 3/u,
    ],
    [
      (out) => out.replace(/(case=switch-back-confirm-fails .*?)running=2\+3/u, '$1running=2'),
      /switch-back-confirm-fails: running 2 != 2\+3/u,
    ],
    [
      (out) => out.replace(/^case=in-rollback-then-deploy.*$/mu, ''),
      /in-rollback-then-deploy: no/u,
    ],
  ]);
});

test('the Web rollout judgment fails closed on a gap, a lost old Web, a replaced ingress or a skipped wait', () => {
  assert.deepEqual(judgeWebRolloutOutput(passingOutput(WEB_ROLLOUT_CASES)), []);
  assertCaught(judgeWebRolloutOutput, passingOutput(WEB_ROLLOUT_CASES), [
    [
      (out) => out.replace(/(case=rolling-deploy .*?)gap=no/u, '$1gap=both'),
      /rolling-deploy: gap both != no/u,
    ],
    [
      (out) => out.replace(/(case=start-fails .*?)kept=yes/u, '$1kept=no'),
      /start-fails: kept no != yes/u,
    ],
    [
      (out) => out.replace(/(case=same-ingress-rebuilt .*?)ingress=a/u, '$1ingress=b'),
      /same-ingress-rebuilt: ingress b != a/u,
    ],
    [
      (out) => out.replace(/(case=rolling-deploy .*?),wait,/u, '$1,'),
      /rolling-deploy: events route:1,start:2,direct:2,route:2,stop:1,rm:1 != /u,
    ],
    [
      (out) => out.replace(/(case=rolling-rollback .*?)order=rolling:none/u, '$1order=none'),
      /rolling-rollback: order none != rolling:none/u,
    ],
    [(out) => out.replace(/^case=low-memory .*$/mu, ''), /low-memory: no result/u],
  ]);
});
