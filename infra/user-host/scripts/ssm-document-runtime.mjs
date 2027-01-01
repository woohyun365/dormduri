// SSM document 본문을 일회용 container(`--network none`)에서 실제로 돌려 본다. document JSON의 runCommand를 그대로
// script로 쓰고, harness 본문·가짜 명령은 document-harness/ 아래 파일이다.
// - guard: Docker·AWS·Secrets Manager에 닿기 전에 끝나는 경로(허용 밖 action, 형식이 틀린 digest, 다른 실행이 잡은 host
//   lock, web document의 TLS 사본 없음, API document의 옛 형식 web 기록·web 점검 mode).
// - deploy path: `aws`·`docker`(web은 `curl`도)를 기록만 하는 가짜 명령으로 바꾸고 배포·자동 복귀·점검 mode·rollback
//   입력 대조·옛 기록 채택(web), migrate 순서·rollout 전 실패·secret 설치 검사(API)를 실행해 exit code, RESULT 줄, host
//   상태 파일을 판정한다. API document의 secret 설치기는 실제 python3로 돈다.
// - web rollout: 가짜 docker에 Web container와 ingress가 읽어 둔 보낼 곳을 두고, 끊지 않는 전환·자리마다의 실패·옛 순서·끊긴 배포
//   뒤의 차례와 요청을 받을 Web이 없던 때를 판정한다.
// - synthetic account: 합성 계정 document의 입력 거부·host lock·API 기록 없음과 가짜 docker 위 one-off 결과(성공·거부·앱 입력
//   거부·실패)를 실행하고 메일 주소·hash가 SSM 출력·host log에 나오지 않는지 본다.
// - SES credentials: SES 발신 credential 갱신 document의 설치(credential 파일·디렉터리 mode, 갱신 script, unit, timer), 갱신·timer
//   실패, host lock을 가짜 aws·systemctl 위에서 실행하고 가짜 credential 값이 SSM 출력·host log에 나오지 않는지 본다.
// - host tools: API 배포가 쓰는 secret 설치 도구 document의 설치(원본 바이트·mode), digest 불일치, host lock을 실행한다. API 배포
//   경로 harness도 이 본문으로 도구를 먼저 설치한다.
// harness image는 `web-build-node`(Debian)에 Debian python3만 더한 일회용 image다(host Ubuntu처럼 python3가 있다).
// node 내장 module만 쓴다(runtime gate에는 package 설치가 없다).
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PAGE_TITLES, previousTitleFormat } from './ingress-smoke.mjs';
import {
  API_DOCUMENT_PATH,
  DOCUMENT_PATH,
  HOST_TOOLS_DOCUMENT_PATH,
  SECRET_BUNDLE_PATH,
  SECRET_CONTRACT_PATH,
  SES_CREDENTIALS_DOCUMENT_PATH,
  SYNTHETIC_ACCOUNT_DOCUMENT_PATH,
} from './ssm-document.mjs';

const HARNESS_DIRECTORY = fileURLToPath(new URL('./document-harness', import.meta.url));
export const HARNESS_LABEL =
  'dormduri.local.created-by=infra/user-host/scripts/ssm-document-runtime.mjs';

// 판정 기준. 각 case의 key는 harness 줄의 같은 key와 같아야 하고, `result`는 마지막 RESULT 줄의 앞부분이다.
export const DOCUMENT_GUARD_CASES = Object.freeze([
  { name: 'action', exit: 2, result: 'RESULT=rejected reason=action' },
  { name: 'digest', exit: 2, result: 'RESULT=rejected reason=digest' },
  { name: 'locked', exit: 75, result: 'RESULT=locked action=deploy' },
  { name: 'tls-missing', exit: 2, result: 'RESULT=failed action=deploy reason=tls-missing' },
  { name: 'release-before-tls', exit: 0, written: 'no', result: 'none' },
]);

const webCase = (name, exit, result, current, previous, flag, extra = {}) => ({
  name,
  exit,
  result,
  current,
  previous,
  flag,
  ...extra,
});
const authCase = (name, action, current, previous, closed) =>
  webCase(name, 0, `RESULT=succeeded action=${action}`, current, previous, 'no', { closed });
// aws 실패는 오류 이름·작업 이름만 남고 원문의 role ARN은 host log·SSM 출력에 없다.
const AWS_ERROR_NAMES_CASE = Object.freeze({
  name: 'aws-errors-keep-names-only',
  exit: 0,
  arn: 'no',
  named: 'yes',
  result: 'none',
});
export const DEPLOY_PATH_CASES = Object.freeze([
  webCase('first-deploy', 0, 'RESULT=succeeded action=deploy', '1', 'none', 'no', {
    format: '2',
    cfrag: 'release',
    apifrag: 'no',
    orphans: 'no',
    apisvc: 'no',
  }),
  webCase('second-deploy', 0, 'RESULT=succeeded action=deploy', '2', '1', 'no', {
    cfrag: 'release',
    pfrag: 'release',
  }),
  webCase(
    'start-failure-rolls-back',
    1,
    'RESULT=failed action=deploy reason=rolled-back-to-current',
    '2',
    '1',
    'no',
  ),
  webCase(
    'smoke-failure-rolls-back',
    1,
    'RESULT=failed action=deploy reason=rolled-back-to-current',
    '2',
    '1',
    'no',
  ),
  webCase(
    'rollback-mismatch',
    2,
    'RESULT=failed action=rollback reason=previous-mismatch',
    '2',
    '1',
    'no',
    { composed: 'no' },
  ),
  // 2차 실패: rollback 대상이 뜨지 않으면 current로 돌아가 exit 1, 새 쌍과 current가 모두 실패하면 점검 mode.
  webCase(
    'rollback-start-failure-keeps-current',
    1,
    'RESULT=failed action=rollback reason=rollback-failed-kept-current',
    '2',
    '1',
    'no',
  ),
  webCase(
    'deploy-and-current-failure-enters-maintenance',
    1,
    'RESULT=failed action=deploy reason=entered-maintenance',
    '2',
    '1',
    'yes',
  ),
  webCase('rollback', 0, 'RESULT=succeeded action=rollback', '1', 'none', 'no', {
    cfrag: 'release',
  }),
  webCase(
    'rollback-without-previous',
    2,
    'RESULT=failed action=rollback reason=no-previous',
    '1',
    'none',
    'no',
  ),
  // 되돌릴 쌍의 정적 page는 그 쌍의 ingress image가 담으므로 제목 형식이 지금 document의 page와 다를 수 있다. 그 쌍으로의
  // rollback과 자동 되돌림도 내부 smoke를 통과해야 한다(가짜 curl이 PREVIOUS_TITLE_FORMAT 쌍에는 이전 형식 제목을 낸다).
  webCase('title-format-setup-deploy', 0, 'RESULT=succeeded action=deploy', '2', '1', 'no'),
  webCase(
    'rollback-to-previous-title-format',
    0,
    'RESULT=succeeded action=rollback',
    '1',
    'none',
    'no',
  ),
  webCase(
    'title-format-auto-rollback-setup',
    0,
    'RESULT=succeeded action=deploy',
    '1',
    'none',
    'no',
  ),
  webCase(
    'smoke-failure-rolls-back-to-previous-title-format',
    1,
    'RESULT=failed action=deploy reason=rolled-back-to-current',
    '1',
    'none',
    'no',
  ),
  // 내부 smoke는 status가 맞아도 다른 화면 제목이나 제목 없는 정적 page를 거부한다.
  webCase(
    'wrong-screen-rolls-back',
    1,
    'RESULT=failed action=deploy reason=rolled-back-to-current',
    '1',
    'none',
    'no',
  ),
  webCase(
    'missing-title-rolls-back',
    1,
    'RESULT=failed action=deploy reason=rolled-back-to-current',
    '1',
    'none',
    'no',
  ),
  // 새 쌍의 문서 출처가 API 게시본 표지가 아니면 내부 smoke가 실패해 current로 되돌린다. 되돌아갈 쌍과 rollback
  // 대상에는 표지를 요구하지 않는다.
  webCase(
    'legal-source-missing-rolls-back',
    1,
    'RESULT=failed action=deploy reason=rolled-back-to-current',
    '1',
    'none',
    'no',
  ),
  webCase('legal-source-setup-deploy', 0, 'RESULT=succeeded action=deploy', '2', '1', 'no'),
  webCase(
    'rollback-to-legal-source-less-previous',
    0,
    'RESULT=succeeded action=rollback',
    '1',
    'none',
    'no',
  ),
  webCase(
    'first-deploy-failure-enters-maintenance',
    1,
    'RESULT=failed action=deploy reason=entered-maintenance',
    'none',
    'none',
    'yes',
  ),
  webCase('maintenance', 0, 'RESULT=succeeded action=maintenance', 'none', 'none', 'yes'),
  webCase(
    'maintenance-ingress-failure',
    1,
    'RESULT=failed action=maintenance reason=maintenance-failed',
    'none',
    'none',
    'yes',
  ),
  // 옛 document 기록: 채택한 기록은 옛 compose 사본을 가리킨다. 새 쌍이 실패하면 그 사본으로 옛 쌍에 돌아가고, 옛 기록으로
  // rollback하면 current도 옛 형식이 된다.
  webCase(
    'legacy-start-failure-rolls-back',
    1,
    'RESULT=failed action=deploy reason=rolled-back-to-current',
    '5',
    '6',
    'no',
    { format: 'legacy', cfrag: 'legacy', pfrag: 'legacy' },
  ),
  webCase('legacy-adopt-deploy', 0, 'RESULT=succeeded action=deploy', '7', '5', 'no', {
    format: '2',
    cfrag: 'release',
    pfrag: 'legacy',
  }),
  webCase('legacy-rollback', 0, 'RESULT=succeeded action=rollback', '5', 'none', 'no', {
    format: 'legacy',
    cfrag: 'legacy',
  }),
  // API 묶음 current가 있으면 그 조각을 함께 넘기고(--remove-orphans는 두 조각일 때만) web·ingress만 다룬다.
  webCase('with-api-current', 0, 'RESULT=succeeded action=deploy', '8', '5', 'no', {
    format: '2',
    apifrag: 'yes',
    orphans: 'yes',
    apisvc: 'no',
    apivar: 'c',
    // API 기록의 관측 설정 digest 경로도 넘긴다(관측 service가 API 조각에 있어 --remove-orphans가 지우지 않는다).
    obsvar: 'e',
  }),
  webCase(
    'legacy-rollback-with-api-current',
    0,
    'RESULT=succeeded action=rollback',
    '5',
    'none',
    'no',
    {
      format: 'legacy',
      cfrag: 'legacy',
      apifrag: 'yes',
      apisvc: 'no',
      apivar: 'c',
      obsvar: 'e',
    },
  ),
  webCase(
    'network-mismatch',
    2,
    'RESULT=failed action=deploy reason=network-mismatch',
    '5',
    'none',
    'no',
    { composed: 'no' },
  ),
  // Auth 닫힌 시각 기록(closed): 닫는 배포가 그 시각을 적고 닫힌 채의 배포·rollback·점검 mode·무응답은 밀지 않으며 열리면 지운다.
  authCase('auth-open-records-nothing', 'deploy', '1', 'none', 'none'),
  webCase(
    'auth-closing-pair-rolled-back-records-nothing',
    1,
    'RESULT=failed action=deploy reason=rolled-back-to-current',
    '1',
    'none',
    'no',
    { closed: 'none' },
  ),
  authCase('auth-closing-records-deploy-time', 'deploy', '2', '1', 'now'),
  authCase('auth-closed-redeploy-keeps-time', 'deploy', '3', '2', 'same'),
  authCase('auth-no-answer-keeps-time', 'deploy', '4', '3', 'same'),
  webCase(
    'auth-maintenance-keeps-time',
    0,
    'RESULT=succeeded action=maintenance',
    '4',
    '3',
    'yes',
    { closed: 'same' },
  ),
  authCase('auth-closed-after-maintenance-keeps-time', 'deploy', '5', '4', 'same'),
  authCase('auth-closed-rollback-keeps-time', 'rollback', '4', 'none', 'same'),
  authCase('auth-closed-without-record-uses-web-record', 'deploy', '6', '4', 'current'),
  authCase('auth-closed-broken-record-uses-web-record', 'deploy', '7', '6', 'current'),
  authCase('auth-open-clears-time', 'deploy', '8', '7', 'none'),
  webCase('sts-failure', 1, 'RESULT=failed action=deploy reason=sts', '8', '7', 'no', {
    composed: 'no',
  }),
  AWS_ERROR_NAMES_CASE,
  // 모든 실행에서: API 묶음 service 이름·project 전체 down 없음, 모든 compose 호출이 `-p dormduri-web`, SSM 출력에 registry 없음.
  {
    name: 'bundle-isolation',
    exit: 0,
    other: 'no',
    down: 'no',
    project: 'yes',
    registry: 'no',
    missing: 'no',
    result: 'none',
  },
]);

// Web container를 바꾸는 순서(ssm/rollout.sh). events는 일어난 차례이고 글자의 뜻은 document-harness/web-rollout.sh 머리에 있다. 시작은
// 묶음 2가 container 2로 도는 host다(previous는 묶음 1). kept는 옛 container가 멈추거나 다시 뜨지 않고 그대로인지, gap은 요청을 받을
// healthy Web이 없거나 둘에 나뉜 때가 있었는지, files는 기록과 떠 있는 Web이 쓰는 조각이 모두 남았는지다.
const webPrepared = (from, to) => `route:${from},start:${to},direct:${to}`;
const webRetired = (number) => `wait,stop:${number},rm:${number}`;
const webRolling = (from, to) => `${webPrepared(from, to)},route:${to},${webRetired(from)}`;
// 끊지 않는 전환이 끝난 host: 새 Web 하나만 남고 보낼 곳 파일은 지워지며 요청을 받을 Web이 늘 하나다.
const webRolledCase = (name, action, [current, previous], [from, to], extra = {}) => ({
  name,
  exit: 0,
  result: `RESULT=succeeded action=${action}`,
  current,
  previous,
  running: to,
  exited: 'none',
  served: to,
  ingress: 'a',
  file: 'none',
  gap: 'no',
  files: 'yes',
  order: 'rolling:none',
  events: webRolling(from, to),
  ...extra,
});
// 실패했지만 옛 Web(container 2)이 그대로 요청을 받는다.
const webKeptCase = (name, events, extra = {}) => ({
  name,
  exit: 1,
  result: 'RESULT=failed action=deploy reason=rolled-back-to-current',
  current: '2',
  previous: '1',
  running: '2',
  exited: 'none',
  served: '2',
  ingress: 'a',
  file: 'none',
  kept: 'yes',
  gap: 'no',
  files: 'yes',
  order: 'rolling:none',
  events,
  ...extra,
});
// 옛 순서: 지금 Web과 ingress를 함께 다시 만든다. container 번호는 1이고 요청이 끊긴다.
const webStopFirstCase = (name, reason, [current, previous], events, extra = {}) => ({
  name,
  exit: 0,
  result: 'RESULT=succeeded action=deploy',
  current,
  previous,
  running: '1',
  exited: 'none',
  served: '1',
  ingress: 'a',
  file: 'none',
  gap: 'yes',
  files: 'yes',
  order: `stop-first:${reason}`,
  events,
  ...extra,
});
const webMaintenanceCase = (name, [current, previous], events, extra = {}) => ({
  name,
  exit: 0,
  result: 'RESULT=succeeded action=maintenance',
  current,
  previous,
  running: 'none',
  served: 'none',
  ingress: 'a',
  files: 'yes',
  events,
  ...extra,
});
const webReplaced = (number) => `replace:${number},start:1,ingress:web`;
// 끊긴 배포: `[자리, 기록의 [current, previous], 정리 events, 정리 뒤 전환의 [옛, 새] 번호, 옛 순서가 여분을 지우는 events, 점검 mode events]`.
const webInterruptedCases = [
  ['before-switch', ['2', '1'], 'route:2,stop:3,rm:3', ['2', '3'], 'stop:3,rm:3', 'stop:2,stop:3'],
  ['after-switch', ['2', '1'], 'route:2,stop:3,rm:3', ['2', '3'], 'stop:3,rm:3', 'stop:2,stop:3'],
  ['after-record', ['3', '2'], 'route:3,stop:2,rm:2', ['3', '4'], 'stop:2,rm:2', 'stop:2,stop:3'],
  ['old-stopped', ['3', '2'], 'route:3,rm:2', ['3', '4'], 'rm:2', 'stop:3'],
].flatMap(([point, [current, previous], settled, [from, to], spare, stopped]) => {
  const events = `${settled},${webRolling(from, to).replace(`route:${from},`, '')}`;
  return [
    webRolledCase(`${point}-then-deploy`, 'deploy', ['4', current], [from, to], { events }),
    webRolledCase(`${point}-then-rollback`, 'rollback', [previous, 'none'], [from, to], {
      events,
    }),
    webMaintenanceCase(`${point}-then-maintenance`, [current, previous], stopped),
    webStopFirstCase(
      `${point}-then-stop-first`,
      'low-memory',
      ['4', current],
      `${spare},${webReplaced(from)}`,
    ),
  ];
});
export const WEB_ROLLOUT_CASES = Object.freeze([
  webStopFirstCase('first-deploy', 'no-recorded-web', ['1', 'none'], 'start:1,ingress:web'),
  webRolledCase('rolling-deploy', 'deploy', ['2', '1'], ['1', '2']),
  // 내용이 같은 ingress는 digest가 달라도 떠 있는 것을 그대로 쓴다(ingress a 그대로, 새로 뜨지 않음).
  webRolledCase('same-ingress-rebuilt', 'deploy', ['3', '2'], ['2', '3']),
  // 내용이 바뀐 ingress만 다시 만들고, 새 ingress는 처음부터 새 Web 이름을 읽는다.
  ...[
    ['changed-ingress', 'deploy', ['4', '3'], ['3', '4'], 'c'],
    ['rolling-rollback', 'rollback', ['3', 'none'], ['4', '5'], 'b'],
  ].map(([name, action, records, [from, to], ingress]) =>
    webRolledCase(name, action, records, [from, to], {
      ingress,
      events: `${webPrepared(from, to)},ingress:${to},route:${to},${webRetired(from)}`,
    }),
  ),
  webRolledCase('same-pair-again', 'deploy', ['2', '1'], ['2', '3']),
  webMaintenanceCase('maintenance', ['2', '1'], 'stop:3'),
  webStopFirstCase('deploy-after-maintenance', 'no-recorded-web', ['3', '2'], webReplaced('3')),
  // 점검 flag를 두고 Web을 내리지 못한 host: 옛 순서가 flag를 지우고 띄운다.
  webStopFirstCase('deploy-under-maintenance-flag', 'maintenance', ['3', '2'], webReplaced('2')),
  webStopFirstCase(
    'rollback-under-maintenance-flag',
    'maintenance',
    ['1', 'none'],
    webReplaced('2'),
    { result: 'RESULT=succeeded action=rollback' },
  ),
  // 지금 Web 이름으로 고정하지 못하면 새 Web을 띄우지 않는다.
  webKeptCase('pin-config-test-fails', 'none'),
  webKeptCase('pin-confirm-fails', 'route:2'),
  webKeptCase('switch-config-test-fails', `${webPrepared('2', '3')},route:2,stop:3,rm:3`),
  webKeptCase('switch-confirm-fails', `${webPrepared('2', '3')},route:3,route:2,stop:3,rm:3`),
  // 옛 Web으로 돌아간 것을 확인하지 못하면 옛 순서로 지금 기록을 다시 띄운다.
  ...[
    ['switch-back-config-test-fails', 'route:3'],
    ['switch-back-confirm-fails', 'route:3,route:2'],
  ].map(([name, routes]) =>
    webKeptCase(name, `${webPrepared('2', '3')},${routes},stop:3,rm:3,${webReplaced('2')}`, {
      running: '1',
      served: '1',
      kept: 'no',
      gap: 'yes',
    }),
  ),
  webKeptCase('start-fails', 'route:2,start:3,stop:3,rm:3'),
  ...['direct-smoke-fails', 'legal-source-missing'].map((name) =>
    webKeptCase(name, `route:2,start:3,${'direct:3,'.repeat(5)}stop:3,rm:3`),
  ),
  webKeptCase('host-smoke-fails', `${webPrepared('2', '3')},route:3,route:2,stop:3,rm:3`),
  // 새 ingress가 뜨지 않으면 앞 ingress를 다시 띄운다. Web은 그대로다.
  webKeptCase(
    'new-ingress-fails',
    `${webPrepared('2', '3')},ingress-failed,ingress:2,route:2,stop:3,rm:3`,
    { gap: 'yes' },
  ),
  webKeptCase('rollback-start-fails', 'route:2,start:3,stop:3,rm:3', {
    result: 'RESULT=failed action=rollback reason=rollback-failed-kept-current',
  }),
  webRolledCase('rollback-without-legal-source', 'rollback', ['1', 'none'], ['2', '3']),
  // 옛 Web을 지우지 못한 배포는 성공이고(경고), 다음 배포가 지운다.
  webRolledCase('old-web-left', 'deploy', ['3', '2'], ['2', '3'], {
    exited: '2',
    file: '3',
    events: webRolling('2', '3').replace(',rm:2', ''),
  }),
  webRolledCase('deploy-after-old-web-left', 'deploy', ['4', '3'], ['3', '4'], {
    events: webRolling('3', '4').replace('route:3,', 'route:3,rm:2,'),
  }),
  webStopFirstCase('current-not-healthy', 'current-not-healthy', ['3', '2'], webReplaced('2')),
  webStopFirstCase('low-memory', 'low-memory', ['3', '2'], webReplaced('2')),
  webStopFirstCase(
    'stop-first-start-fails',
    'low-memory',
    ['3', '2'],
    `replace:1,start:1,${webReplaced('1')}`,
    { exit: 1, result: 'RESULT=failed action=deploy reason=rolled-back-to-current' },
  ),
  webStopFirstCase(
    'stop-first-both-fail',
    'low-memory',
    ['3', '2'],
    `replace:1,start:1,${webReplaced('1')},stop:1`,
    {
      exit: 1,
      result: 'RESULT=failed action=deploy reason=entered-maintenance',
      running: 'none',
      exited: '1',
      served: 'none',
    },
  ),
  // 보낼 곳 파일을 읽지 않는 옛 ingress 판에서의 첫 전환과 그 판으로의 되돌리기.
  webStopFirstCase('ingress-without-route', 'ingress-without-route', ['2', '1'], webReplaced('1')),
  webStopFirstCase(
    'new-ingress-without-route',
    'new-ingress-without-route',
    ['1', 'none'],
    webReplaced('1'),
    { ingress: '0', result: 'RESULT=succeeded action=rollback' },
  ),
  ...webInterruptedCases,
]);

export const API_GUARD_CASES = Object.freeze([
  { name: 'action', exit: 2, aws: 'no', result: 'RESULT=rejected reason=action' },
  { name: 'digest', exit: 2, aws: 'no', result: 'RESULT=rejected reason=digest' },
  { name: 'observability-digest', exit: 2, aws: 'no', result: 'RESULT=rejected reason=digest' },
  { name: 'locked', exit: 75, aws: 'no', result: 'RESULT=locked action=deploy' },
  {
    name: 'web-record-missing',
    exit: 2,
    aws: 'no',
    result: 'RESULT=failed action=deploy reason=web-record-legacy',
  },
  {
    name: 'web-record-legacy',
    exit: 2,
    aws: 'no',
    result: 'RESULT=failed action=deploy reason=web-record-legacy',
  },
  {
    name: 'web-record-legacy-rollback',
    exit: 2,
    aws: 'no',
    result: 'RESULT=failed action=rollback reason=web-record-legacy',
  },
  {
    name: 'web-maintenance',
    exit: 2,
    aws: 'no',
    result: 'RESULT=failed action=deploy reason=web-maintenance',
  },
  {
    name: 'host-tools-missing',
    exit: 2,
    aws: 'no',
    result: 'RESULT=failed action=deploy reason=host-tools',
  },
]);

// 합성 계정 document: 입력·lock·API 기록 거부는 compose 전에 끝나고, one-off 결과는 CLI exit와 거부 이유를 RESULT 줄로 옮긴다.
const synthetic = (name, exit, result, fields = {}) => ({
  name,
  exit,
  docker: 'no',
  args: 'none',
  event: 'no',
  result,
  ...fields,
});
const ranOneOff = (args, event = 'no') => ({ docker: 'yes', args, event });
export const SYNTHETIC_ACCOUNT_CASES = Object.freeze([
  synthetic('action', 2, 'RESULT=rejected reason=action'),
  synthetic('create-without-slot', 2, 'RESULT=rejected reason=action'),
  synthetic('reset-with-slot', 2, 'RESULT=rejected reason=action'),
  synthetic('email', 2, 'RESULT=rejected reason=input'),
  synthetic('hash-parameters', 2, 'RESULT=rejected reason=input'),
  synthetic('hash-newline', 2, 'RESULT=rejected reason=input'),
  synthetic('locked', 75, 'RESULT=locked action=create'),
  synthetic('no-current', 2, 'RESULT=failed action=create reason=no-api-current'),
  synthetic('api-record', 2, 'RESULT=failed action=create reason=api-record'),
  synthetic(
    'created',
    0,
    'RESULT=succeeded action=create slot=cron',
    ranOneOff('create-cron', 'yes'),
  ),
  synthetic(
    'reset',
    0,
    'RESULT=succeeded action=reset-password slot=none',
    ranOneOff('reset', 'yes'),
  ),
  synthetic(
    'refused',
    2,
    'RESULT=failed action=create reason=refused-EMAIL_TAKEN',
    ranOneOff('create-cron'),
  ),
  synthetic(
    'app-input',
    64,
    'RESULT=failed action=create reason=app-input-PASSWORD_HASH_PARAMETERS',
    ranOneOff('create-cron'),
  ),
  synthetic('one-off', 1, 'RESULT=failed action=create reason=one-off', ranOneOff('create-cron')),
  { name: 'synthetic-leak', exit: 0, email: 'no', hash: 'no', result: 'none' },
]);

const ALL_STEPS = 'migrate,reference,grant,smoke,outbox';
// rollout 전 실패: 지금 API(1)는 멈추지 않고, 이번 secret release·migrate 임시 디렉터리·release 디렉터리가 남지 않는다.
const beforeRollout = (name, reason, steps) => ({
  name,
  exit: 1,
  result: `RESULT=failed action=deploy reason=${reason}`,
  current: '1',
  previous: 'none',
  running: '1',
  steps,
  secrets: '1',
  migratedir: '0',
  stopped: 'no',
  apidirs: '1',
  order: 'none',
  obs: 'c',
  obsresult: 'none',
});
// 관측 단계 case: [API current, previous, running], [관측 container 설정, 기록의 설정, 설정 경로 수, RESULT observability].
const obsCase = (
  name,
  exit,
  action,
  [current, previous, running],
  [obs, obsrec, obsdirs, obsresult],
) => ({
  name,
  exit,
  result: `RESULT=succeeded action=${action}`,
  current,
  previous,
  running,
  obs,
  obsrec,
  obsdirs,
  obssecret: 'yes',
  obsresult,
  obsstopped: 'no',
});
// 메일 발신 경로 case: [API current, previous, running]과 메일 확인·outbox 단계 key.
const mailCase = (name, exit, result, [current, previous, running], fields) => ({
  name,
  exit,
  result,
  current,
  previous,
  running,
  ...fields,
});
export const API_DEPLOY_PATH_CASES = Object.freeze([
  {
    name: 'first-deploy',
    exit: 0,
    result: 'RESULT=succeeded action=deploy',
    current: '1',
    previous: 'none',
    running: '1',
    steps: ALL_STEPS,
    secrets: '1',
    link: 'yes',
    migratedir: '0',
    fetched: 'yes',
    cfrag: '1',
    apidirs: '1',
    order: 'yes',
    obs: 'c',
    obsrec: 'c',
    obsdirs: '1',
    obssecret: 'yes',
    obsresult: 'ok',
  },
  beforeRollout('outbox-rows-stop-before-rollout', 'outbox', ALL_STEPS),
  beforeRollout('migrate-failure-stops-before-rollout', 'migrate', 'migrate'),
  beforeRollout('reference-failure-stops-before-rollout', 'reference', 'migrate,reference'),
  beforeRollout('reference-probe-failure-stops-before-rollout', 'reference', 'migrate'),
  beforeRollout('legacy-migrate-image-skips-reference', 'grant', 'migrate,grant'),
  beforeRollout('grant-failure-stops-before-rollout', 'grant', 'migrate,reference,grant'),
  beforeRollout('smoke-failure-stops-before-rollout', 'smoke', 'migrate,reference,grant,smoke'),
  beforeRollout('secret-invalid-stops-before-migrate', 'secret-invalid', 'none'),
  beforeRollout('secret-mode-violation-stops-before-migrate', 'secret-invalid', 'none'),
  beforeRollout('secret-fetch-failure', 'secret-fetch', 'none'),
  beforeRollout('migration-secret-failure', 'migration-secret', 'none'),
  // 지난 실행이 남긴 migrate 임시 디렉터리는 lock 안에서 지운다(beforeRollout의 migratedir 0).
  beforeRollout('leftover-migrate-dir-is-removed', 'secret-fetch', 'none'),
  {
    name: 'second-deploy',
    exit: 0,
    result: 'RESULT=succeeded action=deploy',
    current: '2',
    previous: '1',
    running: '2',
    steps: ALL_STEPS,
    secrets: '2',
    link: 'yes',
    stopped: 'yes',
    cfrag: '2',
    apidirs: '2',
    order: 'yes',
  },
  // 새 API가 readiness·host 안 smoke를 통과하지 못하면 직전 API로 되돌린다(migration은 되돌리지 않는다).
  {
    name: 'start-failure-rolls-back',
    exit: 1,
    result: 'RESULT=failed action=deploy reason=rolled-back-to-current',
    current: '2',
    previous: '1',
    running: '2',
    steps: ALL_STEPS,
    secrets: '2',
    link: 'yes',
    apidirs: '2',
    order: 'yes',
  },
  {
    name: 'smoke-failure-rolls-back',
    exit: 1,
    result: 'RESULT=failed action=deploy reason=rolled-back-to-current',
    current: '2',
    previous: '1',
    running: '2',
    secrets: '2',
    apidirs: '2',
  },
  {
    name: 'rollback-mismatch',
    exit: 2,
    result: 'RESULT=failed action=rollback reason=previous-mismatch',
    current: '2',
    previous: '1',
    running: '2',
    fetched: 'no',
    stopped: 'no',
  },
  // 가입 판정 장치: current 조각에 가입 방식 key가 있고 previous 조각에 없으면 secret·image·rollout 없이 멈춘다(CD의 외부 smoke
  // 실패 되돌림은 이 거부에서 maintenance로 간다).
  {
    name: 'rollback-signup-gate-missing',
    exit: 2,
    result: 'RESULT=failed action=rollback reason=signup-gate-missing',
    current: '2',
    previous: '1',
    running: '2',
    fetched: 'no',
    stopped: 'no',
    steps: 'none',
  },
  {
    name: 'rollback-start-failure-keeps-current',
    exit: 1,
    result: 'RESULT=failed action=rollback reason=rollback-failed-kept-current',
    current: '2',
    previous: '1',
    running: '2',
    steps: 'none',
    secrets: '2',
    order: 'yes',
  },
  // rollback은 migrate를 다시 돌지 않고, secret은 지금 값을 다시 꺼내며, 조각은 previous 기록의 것(첫 배포 release)을 내용
  // 그대로 쓴다(harness가 rollback 전에 그 조각에 옛 document 표지를 더한다, fromprev). 두 조각 모두 가입 방식 key가 없어
  // 가입 판정 장치에 걸리지 않는다.
  {
    name: 'rollback',
    exit: 0,
    result: 'RESULT=succeeded action=rollback',
    current: '1',
    previous: 'none',
    running: '1',
    steps: 'none',
    fetched: 'yes',
    link: 'yes',
    secrets: '2',
    cfrag: '1',
    apidirs: '1',
    order: 'yes',
    fromprev: 'yes',
  },
  {
    name: 'rollback-without-previous',
    exit: 2,
    result: 'RESULT=failed action=rollback reason=no-previous',
    current: '1',
    previous: 'none',
    running: '1',
    fetched: 'no',
  },
  {
    name: 'deploy-and-current-failure-stops-api',
    exit: 1,
    result: 'RESULT=failed action=deploy reason=entered-maintenance',
    current: '1',
    previous: 'none',
    running: 'none',
    apidirs: '1',
    order: 'yes',
  },
  {
    name: 'first-deploy-failure-stops-api',
    exit: 1,
    result: 'RESULT=failed action=deploy reason=entered-maintenance',
    current: 'none',
    previous: 'none',
    running: 'none',
    secrets: '0',
    migratedir: '0',
    apidirs: '0',
  },
  {
    name: 'deploy-after-failure',
    exit: 0,
    result: 'RESULT=succeeded action=deploy',
    current: '7',
    running: '7',
    link: 'yes',
  },
  {
    name: 'maintenance',
    exit: 0,
    result: 'RESULT=succeeded action=maintenance',
    current: '7',
    running: 'none',
    fetched: 'no',
    steps: 'none',
  },
  {
    name: 'deploy-after-maintenance',
    exit: 0,
    result: 'RESULT=succeeded action=deploy',
    current: '8',
    previous: '7',
    running: '8',
    order: 'yes',
  },
  // web current가 옛 형식(복사한 조각 기록은 있고 형식 표지는 없음): deploy는 secret·migrate·rollout 없이 멈추고 maintenance는 된다.
  {
    name: 'legacy-web-blocks-deploy',
    exit: 2,
    result: 'RESULT=failed action=deploy reason=web-record-legacy',
    current: '8',
    running: '8',
    fetched: 'no',
    steps: 'none',
    stopped: 'no',
  },
  {
    name: 'legacy-web-blocks-rollback',
    exit: 2,
    result: 'RESULT=failed action=rollback reason=web-record-legacy',
    current: '8',
    running: '8',
    fetched: 'no',
    steps: 'none',
    stopped: 'no',
  },
  {
    name: 'legacy-web-allows-maintenance',
    exit: 0,
    result: 'RESULT=succeeded action=maintenance',
    current: '8',
    running: 'none',
  },
  // 관측 단계(D-AB14, fail-open): 설정 digest를 바꾼 배포는 관측 container를 그 digest 경로로 다시 만들고, rollback은 previous
  // 기록의 digest로 돌린다. 펼침(파일 빠짐·symlink)·관측 secret이 실패하면 API rollout과 기록은 그대로이고(exit 0,
  // observability=failed) 관측 container는 지금 설정으로 남는다. 관측 up은 실제 compose처럼 새 설정으로 다시 만든 뒤 실패할 수
  // 있어 두 설정 경로를 모두 남긴다. network 호출은 document 상한(1~840초) 안의 timeout으로 감싼다.
  {
    ...obsCase('obs-first-deploy', 0, 'deploy', ['1', 'none', '1'], ['c', 'c', '1', 'ok']),
    obslimit: 'ok',
    obsup: 'yes',
  },
  obsCase('obs-config-change', 0, 'deploy', ['2', '1', '2'], ['d', 'd', '2', 'ok']),
  obsCase('obs-rollback-restores-config', 0, 'rollback', ['1', 'none', '1'], ['c', 'c', '1', 'ok']),
  obsCase('obs-third-deploy', 0, 'deploy', ['3', '1', '3'], ['e', 'e', '2', 'ok']),
  {
    name: 'obs-rollback-mismatch',
    exit: 2,
    result: 'RESULT=failed action=rollback reason=previous-mismatch',
    current: '3',
    previous: '1',
    running: '3',
    obs: 'e',
    obsdirs: '2',
    fetched: 'no',
  },
  obsCase('obs-fill-failure-keeps-api', 0, 'deploy', ['4', '3', '4'], ['e', '4', '1', 'failed']),
  obsCase('obs-symlink-config-refused', 0, 'deploy', ['5', '4', '5'], ['e', '5', '1', 'failed']),
  obsCase('obs-secret-failure-keeps-api', 0, 'deploy', ['6', '5', '6'], ['e', '6', '2', 'failed']),
  {
    ...obsCase('obs-up-failure-keeps-api', 0, 'deploy', ['7', '6', '7'], ['7', '7', '3', 'failed']),
    obsup: 'yes',
    obsdir: 'yes',
  },
  {
    name: 'obs-maintenance-keeps-observability',
    exit: 0,
    result: 'RESULT=succeeded action=maintenance',
    current: '7',
    running: 'none',
    obs: '7',
    obsdirs: '3',
    obsstopped: 'no',
  },
  // 관측 설정만 바뀐 배포는 다른 묶음이다(release-record.mjs의 직전 안전 묶음과 같은 판단): 지금 묶음이 previous가 되고 rollback이
  // 그 설정으로 되돌린다.
  obsCase('obs-only-change', 0, 'deploy', ['7', '7', '7'], ['f', 'f', '2', 'ok']),
  obsCase('obs-only-rollback', 0, 'rollback', ['7', 'none', '7'], ['7', '7', '1', 'ok']),
  // 관측 up이 새 설정(9)으로 다시 만든 뒤 시간 상한에 끊겼다: 직전 설정(7)과 새 설정 경로를 모두 남긴다. 이어 설정 펼침이 두 번
  // 실패해 current·previous가 다른 digest가 돼도 관측 container가 쓰는 설정(9) 경로는 남는다.
  {
    ...obsCase(
      'obs-up-timeout-keeps-both-configs',
      0,
      'deploy',
      ['8', '7', '8'],
      ['9', '9', '2', 'failed'],
    ),
    obslimit: 'ok',
    obsup: 'yes',
    obsdir: 'yes',
  },
  {
    ...obsCase(
      'obs-fill-failure-after-recreate',
      0,
      'deploy',
      ['9', '8', '9'],
      ['9', 'a', '2', 'failed'],
    ),
    obsup: 'no',
    obsdir: 'yes',
  },
  {
    ...obsCase(
      'obs-second-fill-failure-keeps-mounted',
      0,
      'deploy',
      ['2', '9', '2'],
      ['9', 'b', '2', 'failed'],
    ),
    obsup: 'no',
    obsdir: 'yes',
  },
  // upstream image 받기가 상한에 끊기면 container를 다시 만들지 않는다. step 시작부터 830초가 지났으면 network 호출 없이 건너뛴다.
  {
    ...obsCase(
      'obs-image-pull-timeout-keeps-containers',
      0,
      'deploy',
      ['3', '2', '3'],
      ['9', 'a', '3', 'failed'],
    ),
    obslimit: 'ok',
    obsup: 'no',
    obsdir: 'yes',
  },
  {
    ...obsCase(
      'obs-step-budget-exhausted',
      0,
      'deploy',
      ['4', '3', '4'],
      ['9', 'b', '3', 'failed'],
    ),
    obslimit: 'none',
    obsup: 'no',
    obsdir: 'yes',
  },
  // 관측 설정 image 경계(저장소 구조 계획 Owner S5-Q8): 관측 설정 image의 판 조각으로 관측 container를 다시 만든다. 판 조각 없는 설정(판을
  // document가 담던 때의 설정 image)으로 배포하거나 그 묶음으로 되돌리면 앱 image만 바뀌고 관측 container는 지금 설정 그대로다
  // (observability=kept). 그 설정 경로는 정리에서 남는다.
  {
    ...obsCase('obs-pins-recreate', 0, 'deploy', ['5', '4', '5'], ['1', '1', '1', 'ok']),
    obsup: 'yes',
  },
  {
    ...obsCase(
      'obs-legacy-config-keeps-containers',
      0,
      'deploy',
      ['6', '5', '6'],
      ['1', '2', '2', 'kept'],
    ),
    obsup: 'no',
    obsdir: 'yes',
  },
  {
    ...obsCase('obs-after-legacy-config', 0, 'deploy', ['7', '6', '7'], ['3', '3', '2', 'ok']),
    obsup: 'yes',
  },
  {
    ...obsCase(
      'obs-rollback-to-legacy-keeps-observability',
      0,
      'rollback',
      ['6', 'none', '6'],
      ['3', '2', '2', 'kept'],
    ),
    obsup: 'no',
    obsdir: 'yes',
    fromprev: 'yes',
  },
  // 메일 발신 경로와 outbox 단계: 새 API image의 SES 설정 확인이 rollout 전에 돌고(SSM 출력에는 MAIL_CONFIG 줄만,
  // 확인 CLI의 다른 줄은 새지 않음), outbox 단계는
  // host ingress의 Auth 응답으로 정한 단계와 닫힌 시각(기록이 없으면 Web 기록이 바뀐 시각)을 받는다. 확인 실패·credential 디렉터리 없음·Auth 응답
  // 없음은 migrate 없이 멈추고, rollback은 두 확인 없이 되돌린다.
  mailCase('mail-closed-stage', 0, 'RESULT=succeeded action=deploy', ['7', '6', '7'], {
    steps: ALL_STEPS,
    preflight: 'ok',
    stage: 'closed',
    since: 'web-record',
    mailcfg: 'ok',
  }),
  mailCase('mail-open-stage', 0, 'RESULT=succeeded action=deploy', ['8', '7', '8'], {
    steps: ALL_STEPS,
    preflight: 'ok',
    stage: 'open',
    since: 'none',
    mailcfg: 'ok',
  }),
  mailCase(
    'auth-stage-unknown-stops-before-migrate',
    1,
    'RESULT=failed action=deploy reason=auth-stage',
    ['8', '7', '8'],
    {
      steps: 'none',
      preflight: 'ok',
      stage: 'none',
      migratedir: '0',
      stopped: 'no',
    },
  ),
  mailCase(
    'mail-config-failure-stops-before-migrate',
    1,
    'RESULT=failed action=deploy reason=mail-config',
    ['8', '7', '8'],
    {
      steps: 'none',
      preflight: 'failed',
      stage: 'none',
      mailcfg: 'failed',
      stopped: 'no',
    },
  ),
  mailCase(
    'ses-credentials-missing-stops-before-migrate',
    1,
    'RESULT=failed action=deploy reason=mail-config',
    ['8', '7', '8'],
    { steps: 'none', preflight: 'mount', stage: 'none', stopped: 'no' },
  ),
  mailCase(
    'rollback-skips-mail-checks',
    0,
    'RESULT=succeeded action=rollback',
    ['7', 'none', '7'],
    {
      steps: 'none',
      preflight: 'none',
      stage: 'none',
    },
  ),
  // 닫힌 시각은 web document가 적은 기록이 먼저다. 기록이 없거나 형식이 틀리면 Web 기록이 바뀐 시각이다.
  mailCase(
    'mail-closed-stage-recorded-time',
    0,
    'RESULT=succeeded action=deploy',
    ['8', '7', '8'],
    { steps: ALL_STEPS, stage: 'closed', since: 'closed-record' },
  ),
  mailCase('mail-closed-stage-broken-time', 0, 'RESULT=succeeded action=deploy', ['9', '8', '9'], {
    steps: ALL_STEPS,
    stage: 'closed',
    since: 'web-record',
  }),
  // host에 깔린 secret 설치 도구가 이 document와 다른 판이면 secret을 꺼내기 전에 멈춘다. maintenance는 도구를 쓰지 않는다.
  ...['deploy', 'rollback'].map((action) => ({
    name: `host-tools-mismatch-blocks-${action}`,
    exit: 2,
    result: `RESULT=failed action=${action} reason=host-tools`,
    current: '9',
    previous: '8',
    running: '9',
    fetched: 'no',
    steps: 'none',
    stopped: 'no',
  })),
  {
    name: 'host-tools-mismatch-allows-maintenance',
    exit: 0,
    result: 'RESULT=succeeded action=maintenance',
    current: '9',
    running: 'none',
  },
  {
    name: 'deploy-after-host-tools-install',
    exit: 0,
    result: 'RESULT=succeeded action=deploy',
    current: '1',
    running: '1',
    fetched: 'yes',
  },
  AWS_ERROR_NAMES_CASE,
  { name: 'secret-values-stay-off-output', exit: 0, found: 'no', result: 'none' },
  {
    name: 'bundle-isolation',
    exit: 0,
    other: 'no',
    down: 'no',
    project: 'yes',
    registry: 'no',
    missing: 'no',
    result: 'none',
  },
]);

// API container를 바꾸는 순서(rollout.sh). events는 일어난 차례이고 글자의 뜻은 document-harness/api-rollout.sh 머리에 있다. 시작은
// 묶음 2가 container 2로 도는 host다(previous는 묶음 1). kept는 옛 container가 멈추거나 다시 뜨지 않고 그대로인지, gap은 요청을
// 받을 healthy API가 없던 때가 있었는지, files는 기록과 떠 있는 API가 쓰는 파일이 모두 남았는지다.
const switching = (from, to) =>
  `route:${from},start:${to},direct:${to},signal:${from},held:${to},route:${to},smoke:${to}`;
const rolling = (from, to) => `${switching(from, to)},wait,stop:${from},rm:${from}`;
// 무중단 전환이 끝난 host: 새 API 하나만 남고 보낼 곳 파일은 지워지며 요청이 끊긴 때가 없다.
const rolledCase = (name, action, [current, previous], [from, to], extra = {}) => ({
  name,
  exit: 0,
  result: `RESULT=succeeded action=${action}`,
  current,
  previous,
  running: to,
  exited: 'none',
  served: to,
  file: 'none',
  gap: 'no',
  files: 'yes',
  secrets: 2,
  apidirs: previous === 'none' ? 1 : 2,
  steps: action === 'deploy' ? 'ran' : 'none',
  order: 'rolling:none',
  events: rolling(from, to),
  ...extra,
});
// 실패했지만 옛 API(container 2)가 그대로 요청을 받는다.
const keptCase = (name, reason, events, extra = {}) => ({
  name,
  exit: 1,
  result: `RESULT=failed action=deploy reason=${reason}`,
  current: '2',
  previous: '1',
  running: '2',
  exited: 'none',
  served: '2',
  file: 'none',
  kept: 'yes',
  gap: 'no',
  files: 'yes',
  secrets: 2,
  apidirs: 2,
  order: 'rolling:none',
  events,
  ...extra,
});
// 옛 순서: 지금 API를 지운 뒤 새 API를 띄우므로 container 번호는 1이고 요청이 끊긴다.
const stopFirstCase = (name, reason, [current, previous], events, extra = {}) => ({
  name,
  exit: 0,
  result: 'RESULT=succeeded action=deploy',
  current,
  previous,
  running: '1',
  exited: 'none',
  served: '1',
  file: 'none',
  gap: 'yes',
  files: 'yes',
  order: `stop-first:${reason}`,
  events,
  ...extra,
});
const maintenanceCase = (name, [current, previous], events) => ({
  name,
  exit: 0,
  result: 'RESULT=succeeded action=maintenance',
  current,
  previous,
  running: 'none',
  exited: 'none',
  served: 'none',
  file: 'none',
  files: 'yes',
  steps: 'none',
  events,
});
// 보낼 곳을 확인하지 못하면 둘 다 남긴다. 다음 배포는 기록의 API로 확인한 뒤 남은 것을 지우고 전환한다.
const unconfirmedCases = (slug, { pinned, switched, back, served, settled }) => {
  const both = { running: '2+3', served, file: '3', secrets: 3, apidirs: 3 };
  return [
    keptCase(`pin-${slug}-fails`, 'ingress-route', pinned),
    keptCase(`switch-${slug}-fails`, 'rolled-back-to-current', switched),
    keptCase(`switch-back-${slug}-fails`, 'ingress-route', back, both),
    keptCase(`settle-${slug}-fails`, 'ingress-route', settled, {
      ...both,
      steps: 'none',
      order: 'none',
    }),
    rolledCase(`deploy-after-unconfirmed-${slug}`, 'deploy', ['4', '2'], ['2', '3'], {
      events: `route:2,stop:3,rm:3,${rolling('2', '3')}`,
    }),
  ];
};
const handedOver = 'route:2,start:3,direct:3,signal:2,held:3';
const removedNew = 'stop:3,rm:3';
// 끊긴 배포: `[자리, 기록의 [current, previous], 정리 events, 정리 뒤 전환의 [옛, 새] 번호, maintenance events]`.
const interruptedCases = [
  ['before-reload', ['2', '1'], 'route:2,stop:3,rm:3', ['2', '3'], 'stop:2,stop:3,rm:2,rm:3'],
  ['after-record', ['3', '2'], 'route:3,stop:2,rm:2', ['3', '4'], 'stop:2,stop:3,rm:2,rm:3'],
  ['old-stopped', ['3', '2'], 'route:3,rm:2', ['3', '4'], 'stop:3,rm:2,rm:3'],
  ['in-rollback', ['2', '1'], 'route:2,stop:3,rm:3', ['2', '3'], 'stop:2,stop:3,rm:2,rm:3'],
].flatMap(([point, [current, previous], settled, [from, to], stopped]) => {
  const events = `${settled},${rolling(from, to)}`;
  return [
    rolledCase(`${point}-then-rollback`, 'rollback', [previous, 'none'], [from, to], { events }),
    rolledCase(`${point}-then-deploy`, 'deploy', ['4', current], [from, to], { events }),
    maintenanceCase(`${point}-then-maintenance`, [current, previous], `route:api,${stopped}`),
  ];
});
export const API_ROLLOUT_CASES = Object.freeze([
  stopFirstCase('first-deploy', 'no-recorded-api', ['1', 'none'], 'route:api,start:1,smoke:1'),
  rolledCase('rolling-deploy', 'deploy', ['2', '1'], ['1', '2']),
  rolledCase('rolling-rollback', 'rollback', ['1', 'none'], ['2', '3']),
  // 앞 판 document가 배포한 host(표지 있는 API가 돌고 보낼 곳 디렉터리는 없음)에서의 첫 전환과 그 묶음으로의 되돌리기.
  rolledCase('first-switch-on-earlier-host', 'deploy', ['2', '1'], ['1', '2']),
  rolledCase('rollback-to-earlier-host-bundle', 'rollback', ['1', 'none'], ['2', '3']),
  // 같은 묶음을 다시 배포해도 새 container로 바꾼다(운영 첫 전환 확인이 이 길이다).
  rolledCase('same-bundle-again', 'deploy', ['2', '1'], ['2', '3']),
  maintenanceCase('maintenance', ['2', '1'], 'route:api,stop:2,rm:2'),
  stopFirstCase(
    'deploy-after-maintenance',
    'no-recorded-api',
    ['3', '2'],
    'route:api,start:1,smoke:1',
  ),
  ...unconfirmedCases('config-test', {
    pinned: 'none',
    switched: `${handedOver},route:2,${removedNew}`,
    back: switching('2', '3'),
    served: '3',
    settled: 'none',
  }),
  ...unconfirmedCases('confirm', {
    pinned: 'route:2',
    switched: `${handedOver},route:3,route:2,${removedNew}`,
    back: `${switching('2', '3')},route:2`,
    served: '2',
    settled: 'route:2',
  }),
  keptCase('ingress-down', 'ingress-route', 'none'),
  keptCase('start-fails', 'rolled-back-to-current', `route:2,start:3,${removedNew}`),
  keptCase(
    'direct-smoke-fails',
    'rolled-back-to-current',
    `route:2,start:3,${'direct:3,'.repeat(15)}${removedNew}`,
  ),
  // 작업을 넘기지 못하면 보낼 곳은 새 API로 바뀌지 않는다.
  keptCase(
    'hand-over-fails',
    'rolled-back-to-current',
    `route:2,start:3,direct:3,signal:2,${removedNew}`,
  ),
  keptCase(
    'host-smoke-fails',
    'rolled-back-to-current',
    `${switching('2', '3')},route:2,${removedNew}`,
  ),
  keptCase(
    'rollback-start-fails',
    'rollback-failed-kept-current',
    `route:2,start:3,${removedNew}`,
    { result: 'RESULT=failed action=rollback reason=rollback-failed-kept-current', steps: 'none' },
  ),
  rolledCase('rollback-after-failed-rollback', 'rollback', ['1', 'none'], ['2', '3']),
  // 옛 API를 지우지 못한 배포는 성공이고(경고), 다음 배포가 지운다.
  rolledCase('old-api-left', 'deploy', ['3', '2'], ['2', '3'], {
    exited: '2',
    events: `${switching('2', '3')},wait,stop:2`,
  }),
  rolledCase('deploy-after-old-api-left', 'deploy', ['4', '3'], ['3', '4'], {
    events: `route:3,rm:2,${rolling('3', '4')}`,
  }),
  // 옛 순서: 보낼 곳을 기본값으로 돌린 것이 확인된 뒤에만 지금 API를 멈춘다. 다음 배포의 새 API로도 요청이 간다.
  ...[
    ['new-without-job-lock', ['3', '2'], '2'],
    ['current-without-job-lock', ['4', '3'], '1'],
    ['current-not-healthy', ['3', '2'], '2'],
    ['low-memory', ['3', '2'], '2'],
  ].map(([reason, bundles, old]) =>
    stopFirstCase(reason, reason, bundles, `route:api,stop:${old},rm:${old},start:1,smoke:1`),
  ),
  rolledCase('rollback-after-stop-first', 'rollback', ['2', 'none'], ['1', '2']),
  stopFirstCase(
    'ingress-without-route',
    'ingress-without-route',
    ['3', '2'],
    'stop:2,rm:2,start:1,smoke:1',
  ),
  ...[
    ['stop-first-config-test-fails', 'none'],
    ['stop-first-confirm-fails', 'route:api'],
  ].map(([name, events]) =>
    keptCase(name, 'ingress-route', events, { order: 'stop-first:new-without-job-lock' }),
  ),
  stopFirstCase(
    'stop-first-start-fails',
    'new-without-job-lock',
    ['2', '1'],
    'route:api,stop:2,rm:2,start:1,stop:1,rm:1,start:1,smoke:1',
    { exit: 1, result: 'RESULT=failed action=deploy reason=rolled-back-to-current' },
  ),
  stopFirstCase(
    'stop-first-both-fail',
    'new-without-job-lock',
    ['2', '1'],
    'route:api,stop:1,rm:1,start:1,stop:1,rm:1,start:1,stop:1,rm:1',
    {
      exit: 1,
      result: 'RESULT=failed action=deploy reason=entered-maintenance',
      running: 'none',
      served: 'none',
    },
  ),
  // maintenance는 보낼 곳을 돌리지 못해도 API를 멈춘다(경고만).
  maintenanceCase('maintenance-config-test-fails', ['2', '1'], 'stop:2,rm:2'),
  maintenanceCase('maintenance-confirm-fails', ['2', '1'], 'route:api,stop:2,rm:2'),
  ...interruptedCases,
  stopFirstCase(
    'interrupted-ingress-without-route',
    'ingress-without-route',
    ['4', '2'],
    'stop:3,rm:3,stop:2,rm:2,start:1,smoke:1',
  ),
  stopFirstCase(
    'interrupted-without-recorded-api',
    'no-recorded-api',
    ['4', '2'],
    'route:api,stop:3,rm:3,start:1,smoke:1',
  ),
  // compose run으로 뜬 one-off(container 3)는 세지도 지우지도 않는다.
  rolledCase('one-off-left', 'deploy', ['3', '2'], ['2', '4'], { running: '3+4' }),
  // 작업 잠금 표지가 없는 API에 SIGUSR2를 보내거나 docker kill을 쓰지 않는다.
  { name: 'no-kill', exit: 0, killed: 'no', result: 'none' },
]);

// SES 발신 credential 갱신 document(Owner만 보냄). 첫 실행의 갱신 실패는 파일·timer 없이 멈추고, 설치는 credential 파일(0400·10001,
// credential_process JSON)·디렉터리(0500·10001)·갱신 script(0700)·unit 둘·timer를 남기며, 그 뒤 갱신 실패는 지금 파일을 그대로 둔다.
const sesCase = (name, exit, result, fields) => ({ name, exit, result, ...fields });
export const SES_CREDENTIALS_CASES = Object.freeze([
  sesCase('assume-failure-first', 1, 'RESULT=failed action=install reason=refresh', {
    file: 'none',
    timer: 'no',
  }),
  sesCase('installed', 0, 'RESULT=succeeded action=install', {
    file: 'ok',
    dir: 'ok',
    script: 'ok',
    units: 'yes',
    timer: 'yes',
    boot: 'yes',
  }),
  sesCase('assume-failure-keeps-file', 1, 'RESULT=failed action=install reason=refresh', {
    file: 'ok',
    dir: 'ok',
    timer: 'no',
  }),
  { name: 'failure-keeps-current', exit: 0, kept: 'yes', result: 'none' },
  sesCase('timer-failure', 1, 'RESULT=failed action=install reason=timer', { file: 'ok' }),
  sesCase('locked', 75, 'RESULT=locked action=install', {}),
  AWS_ERROR_NAMES_CASE,
  { name: 'ses-credential-values-stay-off-output', exit: 0, found: 'no', result: 'none' },
]);

// host 도구 document(Owner만 보냄): 두 파일을 원본 바이트·0600으로 깔고, digest가 어긋나면 지금 파일을 그대로 둔다.
const hostToolsCase = (name, exit, result, files) => ({ name, exit, result, files });
export const HOST_TOOLS_CASES = Object.freeze([
  hostToolsCase('digest-mismatch-first', 1, 'RESULT=failed action=install reason=digest', 'none'),
  hostToolsCase('installed', 0, 'RESULT=succeeded action=install', 'ok'),
  hostToolsCase(
    'digest-mismatch-keeps-files',
    1,
    'RESULT=failed action=install reason=digest',
    'ok',
  ),
  hostToolsCase('replaces-other-version', 0, 'RESULT=succeeded action=install', 'ok'),
  hostToolsCase('locked', 75, 'RESULT=locked action=install', 'ok'),
]);

// `case=<이름> <key>=<값> ... out=<RESULT 줄>`. RESULT 줄 앞의 UTC 시각은 뗀다.
export function parseCaseLines(output) {
  const results = new Map();
  for (const line of output.split('\n')) {
    const match = /^case=(\S+) (.*?) ?out=(.*)$/u.exec(line);
    if (!match) continue;
    const fields = Object.fromEntries(
      match[2]
        .split(' ')
        .filter(Boolean)
        .map((pair) => [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)]),
    );
    results.set(match[1], { ...fields, result: match[3].replace(/^\S+Z /u, '') });
  }
  return results;
}

export function judgeCases(output, cases) {
  const results = parseCaseLines(output);
  const problems = [];
  for (const expected of cases) {
    const actual = results.get(expected.name);
    if (!actual) {
      problems.push(`${expected.name}: no result`);
      continue;
    }
    for (const [key, value] of Object.entries(expected)) {
      if (key === 'name' || key === 'result') continue;
      if (actual[key] !== String(value))
        problems.push(`${expected.name}: ${key} ${actual[key]} != ${value}`);
    }
    if (actual.result !== expected.result && !actual.result.startsWith(`${expected.result} `)) {
      problems.push(
        `${expected.name}: "${actual.result}" does not start with "${expected.result}"`,
      );
    }
  }
  return problems;
}

export const judgeGuardOutput = (output) => judgeCases(output, DOCUMENT_GUARD_CASES);
export const judgeDeployPathOutput = (output) => judgeCases(output, DEPLOY_PATH_CASES);
export const judgeWebRolloutOutput = (output) => judgeCases(output, WEB_ROLLOUT_CASES);
export const judgeApiGuardOutput = (output) => judgeCases(output, API_GUARD_CASES);
export const judgeApiDeployPathOutput = (output) => judgeCases(output, API_DEPLOY_PATH_CASES);
export const judgeApiRolloutOutput = (output) => judgeCases(output, API_ROLLOUT_CASES);
export const judgeSyntheticAccountOutput = (output) => judgeCases(output, SYNTHETIC_ACCOUNT_CASES);
export const judgeSesCredentialsOutput = (output) => judgeCases(output, SES_CREDENTIALS_CASES);
export const judgeHostToolsOutput = (output) => judgeCases(output, HOST_TOOLS_CASES);

const shellQuote = (value) => `'${String(value).replaceAll("'", "'\\''")}'`;

// `web-build-node`에 python3만 더한 일회용 harness image. 끝나면 removeHarnessImage로 지운다.
export function buildHarnessImage(baseImage) {
  const tag = `dormduri-ssm-harness:${process.pid}-${Date.now()}`;
  const dockerfile = [
    `FROM ${baseImage}`,
    'RUN apt-get update && apt-get install -y --no-install-recommends python3 && rm -rf /var/lib/apt/lists/*',
    '',
  ].join('\n');
  const result = spawnSync(
    'docker',
    ['build', '--quiet', '--label', HARNESS_LABEL, '-t', tag, '-'],
    { input: dockerfile, encoding: 'utf8' },
  );
  if (result.status !== 0) throw new Error(`document harness image build failed: ${result.stderr}`);
  return tag;
}

export function removeHarnessImage(tag) {
  spawnSync('docker', ['image', 'rm', '-f', tag], { stdio: 'ignore' });
}

const documentBody = (repoRoot, documentPath) => {
  const document = JSON.parse(readFileSync(resolve(repoRoot, documentPath), 'utf8'));
  return `${document.mainSteps[0].inputs.runCommand.join('\n')}\n`;
};

function runHarness({ repoRoot, image, documentPath, harness, judge }) {
  const directory = mkdtempSync(join(tmpdir(), 'dormduri-ssm-harness-'));
  try {
    cpSync(HARNESS_DIRECTORY, directory, { recursive: true });
    writeFileSync(join(directory, 'deploy.sh'), documentBody(repoRoot, documentPath));
    // API 배포 harness가 secret 설치 도구를 먼저 설치하는 본문과, 설치 결과를 견줄 원본.
    writeFileSync(
      join(directory, 'host-tools.sh'),
      documentBody(repoRoot, HOST_TOOLS_DOCUMENT_PATH),
    );
    writeFileSync(
      join(directory, 'secret_bundle.py'),
      readFileSync(resolve(repoRoot, SECRET_BUNDLE_PATH)),
    );
    writeFileSync(
      join(directory, 'contract.json'),
      readFileSync(resolve(repoRoot, SECRET_CONTRACT_PATH)),
    );
    writeFileSync(
      join(directory, 'titles.env'),
      [
        `TITLE_MAINTENANCE=${shellQuote(PAGE_TITLES.maintenance)}`,
        `TITLE_COMING_SOON=${shellQuote(PAGE_TITLES.comingSoon)}`,
        `TITLE_NOT_FOUND=${shellQuote(PAGE_TITLES.notFound)}`,
        `TITLE_MAINTENANCE_PREVIOUS=${shellQuote(previousTitleFormat(PAGE_TITLES.maintenance))}`,
        `TITLE_COMING_SOON_PREVIOUS=${shellQuote(previousTitleFormat(PAGE_TITLES.comingSoon))}`,
        `TITLE_NOT_FOUND_PREVIOUS=${shellQuote(previousTitleFormat(PAGE_TITLES.notFound))}`,
        '',
      ].join('\n'),
    );
    chmodSync(directory, 0o755);
    const result = spawnSync(
      'docker',
      [
        'run',
        '--rm',
        '--network',
        'none',
        '--label',
        HARNESS_LABEL,
        '-v',
        `${directory}:/work:ro`,
        '--entrypoint',
        'bash',
        image,
        `/work/${harness}`,
      ],
      { encoding: 'utf8' },
    );
    if (result.status !== 0) throw new Error(`document harness failed: ${result.stderr}`);
    return { output: result.stdout, problems: judge(result.stdout) };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

const webHarness = (harness, judge) => ({ documentPath: DOCUMENT_PATH, harness, judge });
const apiHarness = (harness, judge) => ({ documentPath: API_DOCUMENT_PATH, harness, judge });

export function runDocumentGuardChecks({ repoRoot, image }) {
  return runHarness({ repoRoot, image, ...webHarness('web-guard.sh', judgeGuardOutput) });
}

export function runDeployPathChecks({ repoRoot, image }) {
  return runHarness({ repoRoot, image, ...webHarness('web-deploy.sh', judgeDeployPathOutput) });
}

export function runWebRolloutChecks({ repoRoot, image }) {
  return runHarness({ repoRoot, image, ...webHarness('web-rollout.sh', judgeWebRolloutOutput) });
}

export function runApiDocumentGuardChecks({ repoRoot, image }) {
  return runHarness({ repoRoot, image, ...apiHarness('api-guard.sh', judgeApiGuardOutput) });
}

export function runSyntheticAccountChecks({ repoRoot, image }) {
  return runHarness({
    repoRoot,
    image,
    documentPath: SYNTHETIC_ACCOUNT_DOCUMENT_PATH,
    harness: 'api-synthetic.sh',
    judge: judgeSyntheticAccountOutput,
  });
}

export function runSesCredentialsChecks({ repoRoot, image }) {
  return runHarness({
    repoRoot,
    image,
    documentPath: SES_CREDENTIALS_DOCUMENT_PATH,
    harness: 'api-ses-credentials.sh',
    judge: judgeSesCredentialsOutput,
  });
}

export function runHostToolsChecks({ repoRoot, image }) {
  return runHarness({
    repoRoot,
    image,
    documentPath: HOST_TOOLS_DOCUMENT_PATH,
    harness: 'api-host-tools.sh',
    judge: judgeHostToolsOutput,
  });
}

export function runApiDeployPathChecks({ repoRoot, image }) {
  return runHarness({ repoRoot, image, ...apiHarness('api-deploy.sh', judgeApiDeployPathOutput) });
}

export function runApiRolloutChecks({ repoRoot, image }) {
  return runHarness({ repoRoot, image, ...apiHarness('api-rollout.sh', judgeApiRolloutOutput) });
}

// 모든 검사를 한 harness image로 돌린다. image는 끝나면 지운다.
export function runAllDocumentChecks({ repoRoot, baseImage }) {
  const image = buildHarnessImage(baseImage);
  try {
    return [
      ['user-host-document-guards', runDocumentGuardChecks],
      ['user-host-document-deploy-paths', runDeployPathChecks],
      ['user-host-document-rollout', runWebRolloutChecks],
      ['user-host-api-document-guards', runApiDocumentGuardChecks],
      ['user-host-api-document-deploy-paths', runApiDeployPathChecks],
      ['user-host-api-document-rollout', runApiRolloutChecks],
      ['user-host-synthetic-account-document', runSyntheticAccountChecks],
      ['user-host-ses-credentials-document', runSesCredentialsChecks],
      ['user-host-host-tools-document', runHostToolsChecks],
    ].map(([name, check]) => ({ name, ...check({ repoRoot, image }) }));
  } finally {
    removeHarnessImage(image);
  }
}

// CLI: 모든 검사를 실행하고 어긋난 점이 있으면 exit 1(mutation 검사와 수동 확인에 쓴다). `--output`이면 harness 줄도 낸다.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { loadImageInventory, resolveImageReference } =
    await import('../../tooling/scripts/artifacts/image-inventory.mjs');
  const repoRoot = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
  const inventory = loadImageInventory(repoRoot);
  const baseImage = resolveImageReference(
    repoRoot,
    inventory.images.find((entry) => entry.name === 'web-build-node'),
  );
  let total = 0;
  for (const { name, output, problems } of runAllDocumentChecks({ repoRoot, baseImage })) {
    if (process.argv.includes('--output')) console.log(output.trimEnd());
    for (const problem of problems) console.error(`${name}: ${problem}`);
    console.log(`${name}: ${problems.length} problems.`);
    total += problems.length;
  }
  process.exitCode = total ? 1 : 0;
}
