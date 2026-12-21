import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { test } from 'vitest';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  API_DOCUMENT_NAME,
  API_COMPOSE_PATH,
  DOCUMENT_NAME,
  SES_CREDENTIALS_DOCUMENT_NAME,
} from '../../user-host/scripts/ssm-document.mjs';
import { DEPLOY_DOCUMENT_NAME } from '../../backoffice-host/scripts/ssm-document.mjs';
import {
  API_DEPLOY_DOCUMENT,
  API_SES_SEND_ROLE,
  BACKOFFICE_DEPLOY_DOCUMENT,
  BACKOFFICE_HOST_TARGET,
  DEPLOY_DOCUMENT,
  OBSERVABILITY_FORWARD_DOCUMENTS,
  OBSERVABILITY_PORTS,
  USER_HOST_TARGET,
  checkPolicyTemplates,
  readPolicyTemplates,
} from './policy-templates.mjs';

const repoRoot = resolve(fileURLToPath(new URL('../../..', import.meta.url)));

function mutated(path, change) {
  const files = readPolicyTemplates(repoRoot);
  const policy = JSON.parse(files[path]);
  change(policy);
  files[path] = JSON.stringify(policy);
  return checkPolicyTemplates(files);
}

test('the committed AWS policy templates meet the user host CD trust and permission contract', () => {
  assert.deepEqual(checkPolicyTemplates(readPolicyTemplates(repoRoot)), []);
  assert.equal(DEPLOY_DOCUMENT, DOCUMENT_NAME);
  assert.equal(API_DEPLOY_DOCUMENT, API_DOCUMENT_NAME);
});

test('each widened trust or permission is rejected', () => {
  const sub = 'token.actions.githubusercontent.com:sub';
  const cases = [
    [
      'infra/aws/iam/deploy-role.trust.json',
      (p) => (p.Statement[0].Condition.StringEquals[sub] += '*'),
      /deploy trust: sub contains a wildcard/u,
    ],
    [
      'infra/aws/iam/publish-role.trust.json',
      (p) => {
        p.Statement[0].Condition.StringLike = { [sub]: 'repo:*' };
      },
      /publish trust: conditions must use only StringEquals/u,
    ],
    [
      'infra/aws/iam/deploy-role.trust.json',
      (p) => {
        p.Statement[0].Condition.StringEquals[sub] = p.Statement[0].Condition.StringEquals[
          sub
        ].replace('environment:production', 'ref:refs/heads/main');
      },
      /deploy trust: sub is not the exact environment:production/u,
    ],
    [
      'infra/aws/iam/publish-role.trust.json',
      (p) =>
        delete p.Statement[0].Condition.StringEquals['token.actions.githubusercontent.com:aud'],
      /publish trust: aud is not sts\.amazonaws\.com/u,
    ],
    [
      'infra/aws/iam/github-oidc-sub-template.json',
      (p) => (p.include_claim_keys = ['repo', 'context']),
      /sub template: claim keys/u,
    ],
    [
      'infra/aws/iam/publish-role.permissions.json',
      (p) => p.Statement[1].Action.push('ecr:DeleteRepository'),
      /publish permissions: action ecr:DeleteRepository is not allowed/u,
    ],
    [
      'infra/aws/iam/publish-role.permissions.json',
      (p) => (p.Statement[1].Resource = '*'),
      /publish permissions: ecr:PutImage resource or condition is wider/u,
    ],
    [
      'infra/aws/iam/deploy-role.permissions.json',
      (p) => p.Statement.push({ Effect: 'Allow', Action: 'ssm:UpdateDocument', Resource: '*' }),
      /deploy permissions: action ssm:UpdateDocument is not allowed/u,
    ],
    [
      'infra/aws/iam/deploy-role.permissions.json',
      (p) => (p.Statement[1].Resource = 'arn:aws:ssm:ap-northeast-2::document/AWS-RunShellScript'),
      /deploy permissions: ssm:SendCommand reaches more than/u,
    ],
    [
      'infra/aws/iam/deploy-role.permissions.json',
      (p) => delete p.Statement[0].Condition,
      /deploy permissions: ssm:SendCommand resource or condition is wider/u,
    ],
    [
      'infra/aws/iam/deploy-role.permissions.json',
      (p) => p.Statement.push({ Effect: 'Allow', Action: 'ecr:PutImage', Resource: '*' }),
      /deploy permissions: action ecr:PutImage is not allowed/u,
    ],
    [
      'infra/aws/iam/deploy-role.permissions.json',
      (p) => (p.Statement.find((s) => s.Action === 'ecr:BatchGetImage').Resource = '*'),
      /deploy permissions: ecr:BatchGetImage resource or condition is wider/u,
    ],
    [
      'infra/aws/iam/host-role.trust.json',
      (p) => (p.Statement[0].Principal = { Service: 'ec2.amazonaws.com' }),
      /host trust: principal is not only ssm\.amazonaws\.com/u,
    ],
    [
      'infra/aws/iam/host-role.ecr-pull.json',
      (p) => p.Statement[1].Action.push('ecr:PutImage'),
      /host permissions: action ecr:PutImage is not allowed/u,
    ],
    [
      'infra/aws/ecr/lifecycle-policy.json',
      (p) => (p.rules[0].selection.tagStatus = 'any'),
      /lifecycle 1: selects every image/u,
    ],
    [
      'infra/aws/ecr/lifecycle-policy.json',
      (p) => {
        p.rules[0].rulePriority = 2;
        p.rules[1].rulePriority = 1;
      },
      /lifecycle: deploy- rule is not the first rule/u,
    ],
    [
      'infra/aws/ecr/lifecycle-policy.json',
      (p) => (p.rules[0].selection.countNumber = 1),
      /lifecycle: deploy- keeps fewer than the current and previous pair/u,
    ],
    [
      'infra/aws/iam/host-role.trust.json',
      (p) => (p.Statement[0].Condition.StringEquals['aws:SourceAccount'] = '123456789012'),
      /host-role\.trust\.json: contains a 12-digit account-like number/u,
    ],
  ];
  const apiDocument = 'arn:aws:ssm:ap-northeast-2:<ACCOUNT_ID>:document/dormduri-api-deploy';
  const webDocument = 'arn:aws:ssm:ap-northeast-2:<ACCOUNT_ID>:document/dormduri-web-deploy';
  const webRepository = 'arn:aws:ecr:ap-northeast-2:<ACCOUNT_ID>:repository/dormduri/web';
  cases.push(
    // The api-cd roles are separate from the web-cd roles: their own workflow, environment, repositories and document.
    [
      'infra/aws/iam/api-deploy-role.trust.json',
      (p) => {
        p.Statement[0].Condition.StringEquals[sub] = p.Statement[0].Condition.StringEquals[
          sub
        ].replace('api-cd.yml', 'web-cd.yml');
      },
      /api-deploy trust: sub is not the exact environment:production-api api-cd\.yml subject/u,
    ],
    [
      'infra/aws/iam/api-deploy-role.trust.json',
      (p) => {
        p.Statement[0].Condition.StringEquals[sub] = p.Statement[0].Condition.StringEquals[
          sub
        ].replace('environment:production-api', 'environment:production');
      },
      /api-deploy trust: sub is not the exact/u,
    ],
    [
      'infra/aws/iam/api-publish-role.permissions.json',
      (p) => p.Statement[1].Resource.push(webRepository),
      /api publish permissions: ecr:PutImage resource or condition is wider/u,
    ],
    [
      'infra/aws/iam/api-publish-role.permissions.json',
      (p) => (p.Statement[1].Resource = p.Statement[1].Resource.slice(0, 2)),
      /api publish permissions: ecr:PutImage resource or condition is wider/u,
    ],
    [
      'infra/aws/iam/api-deploy-role.permissions.json',
      (p) => (p.Statement.find((s) => s.Resource === apiDocument).Resource = webDocument),
      /api deploy permissions: ssm:SendCommand reaches more than/u,
    ],
    // 합성 계정 one-off document(auth e2e verification D-AEV5)는 Owner 관리 권한으로만 보낸다.
    [
      'infra/aws/iam/api-deploy-role.permissions.json',
      (p) =>
        (p.Statement.find((s) => s.Resource === apiDocument).Resource = [
          apiDocument,
          'arn:aws:ssm:ap-northeast-2:<ACCOUNT_ID>:document/dormduri-api-synthetic-account',
        ]),
      /api deploy permissions: ssm:SendCommand reaches more than/u,
    ],
    [
      'infra/aws/iam/api-deploy-role.permissions.json',
      (p) =>
        (p.Statement.find((s) => s.Action === 'ssm:DescribeDocument').Resource = [
          apiDocument,
          webDocument,
        ]),
      /api deploy permissions: ssm:DescribeDocument resource or condition is wider/u,
    ],
    [
      'infra/aws/iam/api-deploy-role.permissions.json',
      (p) =>
        p.Statement.push({
          Effect: 'Allow',
          Action: 'secretsmanager:GetSecretValue',
          Resource: '*',
        }),
      /api deploy permissions: action secretsmanager:GetSecretValue is not allowed/u,
    ],
    // The host role reads only the three user host bundles, never the RDS managed master secret or another secret.
    [
      'infra/aws/iam/host-role.secrets-read.json',
      (p) =>
        (p.Statement[0].Resource = [
          'arn:aws:secretsmanager:ap-northeast-2:<ACCOUNT_ID>:secret:/dormduri/*',
        ]),
      /host secrets: secretsmanager:GetSecretValue resource or condition is wider/u,
    ],
    [
      'infra/aws/iam/host-role.secrets-read.json',
      (p) => (p.Statement[0].Resource[0] = p.Statement[0].Resource[0].replace('-??????', '-*')),
      /host secrets: .* has a \* wildcard/u,
    ],
    [
      'infra/aws/iam/host-role.secrets-read.json',
      (p) =>
        (p.Statement[0].Action = [
          'secretsmanager:GetSecretValue',
          'secretsmanager:PutSecretValue',
        ]),
      /host secrets: action secretsmanager:PutSecretValue is not allowed/u,
    ],
    [
      'infra/aws/iam/host-role.ecr-pull.json',
      (p) => (p.Statement[1].Resource = p.Statement[1].Resource.slice(0, 4)),
      /host permissions: ecr:BatchGetImage resource or condition is wider/u,
    ],
    [
      'infra/aws/iam/publish-role.permissions.json',
      (p) =>
        p.Statement[1].Resource.push(
          'arn:aws:ecr:ap-northeast-2:<ACCOUNT_ID>:repository/dormduri/api',
        ),
      /^publish permissions: ecr:PutImage resource or condition is wider/u,
    ],
  );
  // 백오피스 role(backoffice-foundation D-BF16)은 user host role과 따로다: 자기 workflow·environment·repository·document·대상
  // tag만. 첫 owner 등록 code document는 deploy role이 보내지 못한다. host role은 백오피스 묶음 하나만 읽는다.
  const backofficeDocument =
    'arn:aws:ssm:ap-northeast-2:<ACCOUNT_ID>:document/dormduri-backoffice-deploy';
  const bootstrapDocument =
    'arn:aws:ssm:ap-northeast-2:<ACCOUNT_ID>:document/dormduri-backoffice-bootstrap-owner';
  const apiRepository = 'arn:aws:ecr:ap-northeast-2:<ACCOUNT_ID>:repository/dormduri/api';
  const nodeStatement = (p) => p.Statement.find((s) => s.Condition?.StringEquals);
  cases.push(
    [
      'infra/aws/iam/backoffice-deploy-role.trust.json',
      (p) => {
        p.Statement[0].Condition.StringEquals[sub] = p.Statement[0].Condition.StringEquals[
          sub
        ].replace('environment:production-backoffice', 'environment:production-api');
      },
      /backoffice-deploy trust: sub is not the exact environment:production-backoffice backoffice-cd\.yml subject/u,
    ],
    [
      'infra/aws/iam/backoffice-publish-role.trust.json',
      (p) => {
        p.Statement[0].Condition.StringEquals[sub] = p.Statement[0].Condition.StringEquals[
          sub
        ].replace('backoffice-cd.yml', 'api-cd.yml');
      },
      /backoffice-publish trust: sub is not the exact/u,
    ],
    [
      'infra/aws/iam/backoffice-deploy-role.permissions.json',
      (p) =>
        (nodeStatement(p).Condition.StringEquals['ssm:resourceTag/dormduri-deploy-target'] =
          'user-app'),
      /backoffice deploy permissions: ssm:SendCommand resource or condition is wider/u,
    ],
    [
      'infra/aws/iam/backoffice-deploy-role.permissions.json',
      (p) =>
        (p.Statement.find(
          (s) => s.Resource === backofficeDocument && s.Action === 'ssm:SendCommand',
        ).Resource = [backofficeDocument, bootstrapDocument]),
      /backoffice deploy permissions: ssm:SendCommand reaches more than/u,
    ],
    [
      'infra/aws/iam/backoffice-deploy-role.permissions.json',
      (p) => p.Statement.find((s) => s.Action === 'ecr:BatchGetImage').Resource.push(apiRepository),
      /backoffice deploy permissions: ecr:BatchGetImage resource or condition is wider/u,
    ],
    [
      'infra/aws/iam/backoffice-publish-role.permissions.json',
      (p) => p.Statement[1].Resource.push(apiRepository),
      /backoffice publish permissions: ecr:PutImage resource or condition is wider/u,
    ],
    [
      'infra/aws/iam/backoffice-host-role.ecr-pull.json',
      (p) => p.Statement[1].Resource.push(apiRepository),
      /backoffice host permissions: ecr:BatchGetImage resource or condition is wider/u,
    ],
    [
      'infra/aws/iam/backoffice-host-role.secrets-read.json',
      (p) =>
        p.Statement[0].Resource.push(
          'arn:aws:secretsmanager:ap-northeast-2:<ACCOUNT_ID>:secret:/dormduri/production/api/runtime-??????',
        ),
      /backoffice host secrets: secretsmanager:GetSecretValue resource or condition is wider/u,
    ],
    [
      'infra/aws/iam/backoffice-host-role.secrets-read.json',
      (p) => (p.Statement[0].Resource[0] = p.Statement[0].Resource[0].replace('-??????', '*')),
      /backoffice host secrets: .* has a \* wildcard/u,
    ],
    [
      'infra/aws/iam/host-role.ecr-pull.json',
      (p) =>
        p.Statement[1].Resource.push(
          'arn:aws:ecr:ap-northeast-2:<ACCOUNT_ID>:repository/dormduri/backoffice-api',
        ),
      /^host permissions: ecr:BatchGetImage resource or condition is wider/u,
    ],
  );
  // 관측 permission set은 user host의 관측 port 셋만 연다. DB 포워딩 document, 기본 shell, 백오피스 host, 다른 port에 닿지 않는다.
  const grafanaDocument = 'infra/aws/ssm/dormduri-obs-grafana.json';
  const forwardPermissions = 'infra/aws/iam/observability-forward.permissions.json';
  const remoteHostDocument =
    'arn:aws:ssm:ap-northeast-2:<ACCOUNT_ID>:document/AWS-StartPortForwardingSessionToRemoteHost';
  const startNode = (p) =>
    p.Statement.find((s) => s.Action === 'ssm:StartSession' && s.Condition?.StringEquals);
  const startDocuments = (p) =>
    p.Statement.find((s) => s.Action === 'ssm:StartSession' && !s.Condition?.StringEquals);
  cases.push(
    [
      grafanaDocument,
      (p) => {
        p.parameters.portNumber = { type: 'String', allowedPattern: '^[0-9]{1,5}$' };
        p.properties.portNumber = '{{ portNumber }}';
      },
      /observability forward document dormduri-obs-grafana: parameters are not only localPortNumber/u,
    ],
    [
      grafanaDocument,
      (p) => {
        p.parameters.host = { type: 'String', default: 'localhost' };
        p.properties.host = '{{ host }}';
      },
      /observability forward document dormduri-obs-grafana: properties are not a local port forwarding/u,
    ],
    [
      grafanaDocument,
      (p) => (p.properties.portNumber = '9480'),
      /observability forward document dormduri-obs-grafana: does not forward only port 3001/u,
    ],
    [
      'infra/aws/ssm/dormduri-obs-prometheus.json',
      (p) => (p.properties.portNumber = '3001'),
      /observability forward document dormduri-obs-prometheus: does not forward only port 9090/u,
    ],
    [
      grafanaDocument,
      (p) => (p.sessionType = 'Standard_Stream'),
      /observability forward document dormduri-obs-grafana: not a Port session/u,
    ],
    [
      forwardPermissions,
      (p) => startDocuments(p).Resource.push(remoteHostDocument),
      /observability forward permissions: ssm:StartSession reaches more than the user host and the observability documents/u,
    ],
    [
      forwardPermissions,
      (p) => delete startNode(p).Condition.BoolIfExists,
      /observability forward permissions: ssm:StartSession resource or condition is wider/u,
    ],
    [
      forwardPermissions,
      (p) => delete startDocuments(p).Condition,
      /observability forward permissions: ssm:StartSession resource or condition is wider/u,
    ],
    [
      forwardPermissions,
      (p) =>
        (startNode(p).Condition.StringEquals['ssm:resourceTag/dormduri-deploy-target'] =
          'backoffice-app'),
      /observability forward permissions: ssm:StartSession resource or condition is wider/u,
    ],
    [
      forwardPermissions,
      (p) =>
        p.Statement.push({ Effect: 'Allow', Action: 'rds:DescribeDBInstances', Resource: '*' }),
      /observability forward permissions: action rds:DescribeDBInstances is not allowed/u,
    ],
    [
      forwardPermissions,
      (p) => delete p.Statement.find((s) => s.Action.includes('ssm:TerminateSession')).Condition,
      /observability forward permissions: ssm:TerminateSession resource or condition is wider/u,
    ],
    [
      forwardPermissions,
      (p) => delete startNode(p).Condition.StringEquals,
      /observability forward permissions: ssm:StartSession resource or condition is wider/u,
    ],
    [
      forwardPermissions,
      (p) => (startNode(p).Condition.BoolIfExists['aws:MultiFactorAuthPresent'] = 'true'),
      /observability forward permissions: ssm:StartSession resource or condition is wider/u,
    ],
    [
      forwardPermissions,
      (p) => (startDocuments(p).Condition.StringLike = { 'aws:PrincipalTag/team': '*' }),
      /observability forward permissions: ssm:StartSession resource or condition is wider/u,
    ],
    [
      grafanaDocument,
      (p) => (p.properties.type = 'Standard_Stream'),
      /observability forward document dormduri-obs-grafana: properties are not a local port forwarding/u,
    ],
    [
      grafanaDocument,
      (p) => (p.properties.localPortNumber = '3001'),
      /observability forward document dormduri-obs-grafana: properties are not a local port forwarding/u,
    ],
  );
  for (const [path, change, expected] of cases) {
    const problems = mutated(path, change);
    assert.ok(
      problems.some((problem) => expected.test(problem)),
      `${expected}: ${problems.join(' | ')}`,
    );
  }
});

test('the committed backoffice role templates name the backoffice-cd workflow, environment and document', () => {
  assert.equal(BACKOFFICE_DEPLOY_DOCUMENT, DEPLOY_DOCUMENT_NAME);
  assert.notEqual(BACKOFFICE_HOST_TARGET, USER_HOST_TARGET);
  const files = readPolicyTemplates(repoRoot);
  assert.doesNotMatch(
    files['infra/aws/iam/backoffice-deploy-role.permissions.json'],
    /bootstrap-owner/u,
  );
});

// 앱 밖 owner 회수·재설정 code document(OA-R14)는 Owner 관리 권한으로만 보낸다.
test('no role template names the owner recovery document', () => {
  const files = readPolicyTemplates(repoRoot);
  const roles = Object.keys(files).filter((path) => path.startsWith('infra/aws/iam/'));
  assert.ok(roles.includes('infra/aws/iam/backoffice-deploy-role.permissions.json'));
  for (const path of roles) assert.doesNotMatch(files[path], /owner-recovery/u, path);
});

test('no CD role template names the synthetic account document', () => {
  const files = readPolicyTemplates(repoRoot);
  const roles = Object.keys(files).filter((path) => path.startsWith('infra/aws/iam/'));
  assert.ok(roles.includes('infra/aws/iam/api-deploy-role.permissions.json'));
  for (const path of roles) assert.doesNotMatch(files[path], /synthetic-account/u, path);
});

// secret 설치 도구와 SES credential 갱신 script는 root로 도는 파일을 host에 남기므로 Owner만 보낸다.
test('no CD role template names the host tools or SES credential documents', () => {
  const files = readPolicyTemplates(repoRoot);
  const roles = Object.keys(files).filter((path) => path.startsWith('infra/aws/iam/'));
  assert.ok(roles.includes('infra/aws/iam/api-deploy-role.permissions.json'));
  for (const path of roles)
    assert.doesNotMatch(
      files[path],
      /document\/dormduri-api-(?:host-tools|ses-credentials)/u,
      path,
    );
});

test('the observability forward documents open only the loopback ports the API bundle binds for the three tools', () => {
  const files = readPolicyTemplates(repoRoot);
  for (const document of Object.keys(OBSERVABILITY_FORWARD_DOCUMENTS))
    assert.ok(files[`infra/aws/ssm/${document}.json`], document);
  // Grafana·Prometheus·Alertmanager는 host loopback에만 bind한다. Port를 바꾸면 document와 이 목록도 같이 바꾼다.
  const compose = readFileSync(resolve(repoRoot, API_COMPOSE_PATH), 'utf8');
  const loopback = [...compose.matchAll(/'127\.0\.0\.1:(\d+):\d+'/gu)].map((match) => match[1]);
  assert.deepEqual([...loopback].sort(), [...OBSERVABILITY_PORTS].sort());
});

test('a missing or extra observability forward document is rejected', () => {
  const missing = readPolicyTemplates(repoRoot);
  delete missing['infra/aws/ssm/dormduri-obs-alertmanager.json'];
  assert.match(checkPolicyTemplates(missing).join(' | '), /policy files differ/u);
  const extra = readPolicyTemplates(repoRoot);
  extra['infra/aws/ssm/dormduri-obs-shell.json'] = extra['infra/aws/ssm/dormduri-obs-grafana.json'];
  assert.match(checkPolicyTemplates(extra).join(' | '), /policy files differ/u);
});

test('the ssm directory read takes every .json file on disk and nothing else', () => {
  const root = mkdtempSync(join(tmpdir(), 'policy-templates-'));
  try {
    for (const directory of ['iam', 'ecr', 'ssm'])
      cpSync(resolve(repoRoot, 'infra/aws', directory), join(root, 'infra/aws', directory), {
        recursive: true,
      });
    writeFileSync(join(root, 'infra/aws/ssm/README.md'), 'notes\n');
    assert.deepEqual(checkPolicyTemplates(readPolicyTemplates(root)), []);
    cpSync(
      join(root, 'infra/aws/ssm/dormduri-obs-grafana.json'),
      join(root, 'infra/aws/ssm/dormduri-obs-shell.json'),
    );
    assert.match(
      checkPolicyTemplates(readPolicyTemplates(root)).join(' | '),
      /policy files differ/u,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// API SES 발신(메일 발신 실패의 고침): user host role만 발신 전용 role을 assume하고, 그 role은 dormduri.com From 주소와 구성 세트
// 하나로만 보내며 배포 전 메일 설정 확인의 읽기 셋만 한다. 갱신 document는 어느 CD role도 보내지 못한다.
test('the API SES sending role is assumed only by the user host role and sends only from the domain', () => {
  const files = readPolicyTemplates(repoRoot);
  const refresh = readFileSync(
    resolve(repoRoot, 'infra/user-host/api/ses-credentials/ses-credentials-refresh.sh'),
    'utf8',
  );
  assert.match(refresh, new RegExp(`^role=${API_SES_SEND_ROLE}$`, 'mu'));
  assert.match(
    files['infra/aws/iam/host-role.ses-assume.json'],
    new RegExp(`role/${API_SES_SEND_ROLE}"`, 'u'),
  );
  const roles = Object.keys(files).filter((path) => path.startsWith('infra/aws/iam/'));
  for (const path of roles) assert.ok(!files[path].includes(SES_CREDENTIALS_DOCUMENT_NAME), path);
  const configSet = 'arn:aws:ses:ap-northeast-2:<ACCOUNT_ID>:configuration-set/dormduri-production';
  for (const [path, change, expected] of [
    [
      'infra/aws/iam/api-ses-send-role.trust.json',
      (p) => (p.Statement[0].Principal.AWS = 'arn:aws:iam::<ACCOUNT_ID>:root'),
      /ses send trust: principal is not only the user host role/u,
    ],
    [
      'infra/aws/iam/api-ses-send-role.trust.json',
      (p) => (p.Statement[0].Action = ['sts:AssumeRole', 'sts:TagSession']),
      /ses send trust: action is not only sts:AssumeRole/u,
    ],
    [
      'infra/aws/iam/api-ses-send-role.permissions.json',
      (p) => delete p.Statement[0].Condition,
      /ses send permissions: ses:SendEmail resource or condition is wider/u,
    ],
    [
      'infra/aws/iam/api-ses-send-role.permissions.json',
      (p) => (p.Statement[0].Condition.StringLike['ses:FromAddress'] = '*'),
      /ses send permissions: ses:SendEmail resource or condition is wider/u,
    ],
    [
      'infra/aws/iam/api-ses-send-role.permissions.json',
      (p) => (p.Statement[0].Resource = [configSet, 'arn:aws:ses:*:<ACCOUNT_ID>:identity/*']),
      /ses send permissions: ses:SendEmail resource or condition is wider/u,
    ],
    [
      'infra/aws/iam/api-ses-send-role.permissions.json',
      (p) => (p.Statement[2].Resource = '*'),
      /ses send permissions: ses:GetConfigurationSet resource or condition is wider/u,
    ],
    [
      'infra/aws/iam/api-ses-send-role.permissions.json',
      (p) => p.Statement.push({ Effect: 'Allow', Action: 'ses:SendRawEmail', Resource: '*' }),
      /ses send permissions: action ses:SendRawEmail is not allowed/u,
    ],
    [
      'infra/aws/iam/host-role.ses-assume.json',
      (p) => (p.Statement[0].Resource = 'arn:aws:iam::<ACCOUNT_ID>:role/*'),
      /host ses assume: sts:AssumeRole resource or condition is wider/u,
    ],
  ]) {
    const problems = mutated(path, change);
    assert.ok(
      problems.some((problem) => expected.test(problem)),
      `${expected}: ${problems.join(' | ')}`,
    );
  }
});
