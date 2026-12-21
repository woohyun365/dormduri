// AWS 정책 원본(infra/aws/iam/*.json, infra/aws/ssm/*.json, infra/aws/ecr/lifecycle-policy.json) 계약. 각 함수는 어긋난 점의
// 목록을 돌려준다(빈 목록 = 통과). 기준: OIDC trust는 aud와 정확한 sub를 StringEquals로만 받는다. role은 workflow마다
// 나뉜다: web-cd(`publish-role.*`·`deploy-role.*`, web·ingress 두 repository와 `dormduri-web-deploy`)와 api-cd
// (`api-publish-role.*`·`api-deploy-role.*`, api·api-migrate·observability-config 세 repository와 `dormduri-api-deploy`,
// D-AB12). publish는 자기 repository push만, deploy는 tag 붙은 managed node와 자기 document 하나에만 SendCommand(document
// 갱신 권한 없음)와 provenance 검증용 manifest 읽기. host role은 다섯 repository pull과 user host 묶음 secret 셋의
// GetSecretValue만(D-AB7, 이름 뒤 Secrets Manager suffix 6자만 wildcard). 식별자는 placeholder(infra/README.md#운영-환경과-비용 식별자 규칙).
// 백오피스(backoffice-foundation D-BF16): backoffice-cd(`backoffice-publish-role.*`·`backoffice-deploy-role.*`, 백오피스 세
// repository와 `dormduri-backoffice-deploy`, 대상 tag `backoffice-app`)와 백오피스 host role(`backoffice-host-role.*`, 세
// repository pull과 `/dormduri/production/backoffice` 하나). 백오피스 host role의 신뢰 정책은 host-role.trust.json과 같다.
// 첫 owner 등록 code document(`dormduri-backoffice-bootstrap-owner`), 앱 밖 owner 명령 document(`dormduri-backoffice-owner-recovery`), 합성 계정 one-off document(`dormduri-api-synthetic-account`),
// SES credential 갱신 document(`dormduri-api-ses-credentials`)와 host 도구 document(`dormduri-api-host-tools`)는 어느 CD role도 보낼 수 없다(Owner 관리 권한만, deploy role의 SendCommand는 자기 document 하나).
// API SES 발신(`api-ses-send-role.*`·`host-role.ses-assume.json`): user host role(이름은 `<USER_HOST_ROLE_NAME>`)만 발신 전용 role
// `dormduri-api-ses-send`를 assume하고, 그 role은 `dormduri.com` 주소에서 구성 세트 `dormduri-production`으로 보내는 SendEmail과
// 배포 전 메일 설정 확인의 읽기 셋(계정 발송 상태·구성 세트·발신 domain)만 한다. host role의 SES 권한은 그 assume 하나다.
// 관측 도구 접속(`ssm/dormduri-obs-*.json`·`iam/observability-forward.permissions.json`): 관측 permission set은 user host
// (tag `user-app`)에 관측 session document 셋으로만 session을 열고, document마다 관측 loopback port 하나를 고정한다. 기본
// shell document는 AWS 문서가 권하는 ssm:SessionDocumentAccessCheck로도 막는다(조건 없는 운영자 permission set도 document 없는
// StartSession이 거부됨을 시험했지만, 그 거부에 기대지 않는다).
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const REGION = 'ap-northeast-2';
export const REPOSITORIES = Object.freeze(['dormduri/web', 'dormduri/ingress']);
export const DEPLOY_DOCUMENT = 'dormduri-web-deploy';
export const API_REPOSITORIES = Object.freeze([
  'dormduri/api',
  'dormduri/api-migrate',
  'dormduri/observability-config',
]);
export const API_DEPLOY_DOCUMENT = 'dormduri-api-deploy';
export const HOST_SECRETS = Object.freeze([
  '/dormduri/production/api/runtime',
  '/dormduri/production/api/migration',
  '/dormduri/production/observability',
]);
export const BACKOFFICE_REPOSITORIES = Object.freeze([
  'dormduri/backoffice-api',
  'dormduri/backoffice-web',
  'dormduri/backoffice-ingress',
  'dormduri/backoffice-observability-config',
]);
export const BACKOFFICE_DEPLOY_DOCUMENT = 'dormduri-backoffice-deploy';
export const BACKOFFICE_HOST_SECRETS = Object.freeze(['/dormduri/production/backoffice']);
export const USER_HOST_TARGET = 'user-app';
export const BACKOFFICE_HOST_TARGET = 'backoffice-app';
// Grafana·Prometheus·Alertmanager의 host loopback port(infra/user-host/api/compose.yml)마다 document 하나. Loki는 Grafana로만
// 본다. Port를 매개변수로 받지 않고 고정한다(AWS session document schema의 Port 예시와 같은 모양).
export const OBSERVABILITY_FORWARD_DOCUMENTS = Object.freeze({
  'dormduri-obs-grafana': '3001',
  'dormduri-obs-prometheus': '9090',
  'dormduri-obs-alertmanager': '9093',
});
export const OBSERVABILITY_PORTS = Object.freeze(Object.values(OBSERVABILITY_FORWARD_DOCUMENTS));
export const PLACEHOLDERS = Object.freeze([
  '<ACCOUNT_ID>',
  '<GITHUB_OWNER_ID>',
  '<GITHUB_REPO_ID>',
  '<USER_HOST_ROLE_NAME>',
]);
export const API_SES_SEND_ROLE = 'dormduri-api-ses-send';
export const SES_FROM_DOMAIN = 'dormduri.com';
export const SES_CONFIGURATION_SET = 'dormduri-production';
const OIDC_PROVIDER = 'token.actions.githubusercontent.com';
const workflowRef = (workflow) =>
  `woohyun365/dormduri/.github/workflows/${workflow}@refs/heads/main`;
export const OIDC_CONTEXTS = Object.freeze({
  publish: 'ref:refs/heads/main',
  deploy: 'environment:production',
  'api-publish': 'ref:refs/heads/main',
  'api-deploy': 'environment:production-api',
  'backoffice-publish': 'ref:refs/heads/main',
  'backoffice-deploy': 'environment:production-backoffice',
});
const OIDC_WORKFLOWS = Object.freeze({
  publish: 'web-cd.yml',
  deploy: 'web-cd.yml',
  'api-publish': 'api-cd.yml',
  'api-deploy': 'api-cd.yml',
  'backoffice-publish': 'backoffice-cd.yml',
  'backoffice-deploy': 'backoffice-cd.yml',
});
export const PUBLISH_ACTIONS = Object.freeze([
  'ecr:BatchCheckLayerAvailability',
  'ecr:BatchGetImage',
  'ecr:CompleteLayerUpload',
  'ecr:InitiateLayerUpload',
  'ecr:PutImage',
  'ecr:UploadLayerPart',
]);

const repositoryArnsOf = (names) =>
  names.map((name) => `arn:aws:ecr:${REGION}:<ACCOUNT_ID>:repository/${name}`).sort();
const documentArnOf = (name) => `arn:aws:ssm:${REGION}:<ACCOUNT_ID>:document/${name}`;
const nodeArn = `arn:aws:ssm:${REGION}:<ACCOUNT_ID>:managed-instance/*`;

const asList = (value) => (Array.isArray(value) ? value : value === undefined ? [] : [value]);
const sameSet = (left, right) =>
  JSON.stringify([...asList(left)].sort()) === JSON.stringify([...asList(right)].sort());

export function expectedSubject(role) {
  return `repo:woohyun365@<GITHUB_OWNER_ID>/dormduri@<GITHUB_REPO_ID>:${OIDC_CONTEXTS[role]}:job_workflow_ref:${workflowRef(OIDC_WORKFLOWS[role])}`;
}

// 파일 원문에 실제 식별자처럼 보이는 값이 없고 placeholder만 쓰는지 본다.
export function identifierProblems(name, source) {
  const problems = [];
  if (/\b\d{12}\b/u.test(source)) problems.push(`${name}: contains a 12-digit account-like number`);
  for (const placeholder of source.match(/<[^>]+>/gu) ?? []) {
    if (!PLACEHOLDERS.includes(placeholder))
      problems.push(`${name}: unknown placeholder ${placeholder}`);
  }
  return problems;
}

export function oidcTrustProblems(role, policy) {
  const problems = [];
  const statements = asList(policy.Statement);
  if (statements.length !== 1) return [`${role} trust: expected one statement`];
  const [statement] = statements;
  if (statement.Effect !== 'Allow') problems.push(`${role} trust: effect is not Allow`);
  if (
    statement.Principal?.Federated !== `arn:aws:iam::<ACCOUNT_ID>:oidc-provider/${OIDC_PROVIDER}`
  ) {
    problems.push(`${role} trust: principal is not the GitHub OIDC provider`);
  }
  if (!sameSet(statement.Action, ['sts:AssumeRoleWithWebIdentity']))
    problems.push(`${role} trust: action is not only sts:AssumeRoleWithWebIdentity`);
  const operators = Object.keys(statement.Condition ?? {});
  if (!sameSet(operators, ['StringEquals']))
    problems.push(`${role} trust: conditions must use only StringEquals`);
  const equals = statement.Condition?.StringEquals ?? {};
  if (equals[`${OIDC_PROVIDER}:aud`] !== 'sts.amazonaws.com')
    problems.push(`${role} trust: aud is not sts.amazonaws.com`);
  const subject = equals[`${OIDC_PROVIDER}:sub`];
  if (subject !== expectedSubject(role))
    problems.push(
      `${role} trust: sub is not the exact ${OIDC_CONTEXTS[role]} ${OIDC_WORKFLOWS[role]} subject`,
    );
  if (/[*?]/u.test(String(subject))) problems.push(`${role} trust: sub contains a wildcard`);
  return problems;
}

export function subjectTemplateProblems(template) {
  const problems = [];
  if (template.use_default !== false) problems.push('sub template: use_default is not false');
  if (template.use_immutable_subject !== true)
    problems.push('sub template: use_immutable_subject is not true');
  if (JSON.stringify(template.include_claim_keys) !== '["repo","context","job_workflow_ref"]')
    problems.push('sub template: claim keys are not repo, context, job_workflow_ref');
  return problems;
}

function allowedStatements(name, policy, allowed) {
  const problems = [];
  for (const statement of asList(policy.Statement)) {
    if (statement.Effect !== 'Allow' || statement.NotAction || statement.NotResource) {
      problems.push(`${name}: statement ${statement.Sid ?? '?'} is not a plain Allow`);
      continue;
    }
    for (const action of asList(statement.Action)) {
      const rule = allowed[action];
      if (!rule) {
        problems.push(`${name}: action ${action} is not allowed`);
        continue;
      }
      if (!rule(asList(statement.Resource).sort(), statement.Condition)) {
        problems.push(`${name}: ${action} resource or condition is wider than allowed`);
      }
    }
  }
  const granted = asList(policy.Statement).flatMap((statement) => asList(statement.Action));
  for (const action of Object.keys(allowed)) {
    if (!granted.includes(action)) problems.push(`${name}: ${action} is missing`);
  }
  return problems;
}

const anyResource = (resources, condition) => sameSet(resources, ['*']) && !condition;
const exactly = (expected) => (resources, condition) => sameSet(resources, expected) && !condition;

export function publishPermissionProblems(
  policy,
  { name = 'publish permissions', repositories = REPOSITORIES } = {},
) {
  const repositoryRule = exactly(repositoryArnsOf(repositories));
  return allowedStatements(name, policy, {
    'ecr:GetAuthorizationToken': anyResource,
    ...Object.fromEntries(PUBLISH_ACTIONS.map((action) => [action, repositoryRule])),
  });
}

export function deployPermissionProblems(
  policy,
  {
    name = 'deploy permissions',
    repositories = REPOSITORIES,
    document = DEPLOY_DOCUMENT,
    target = USER_HOST_TARGET,
  } = {},
) {
  const problems = [];
  const documentArn = documentArnOf(document);
  const repositoryRule = exactly(repositoryArnsOf(repositories));
  const sendResources = asList(policy.Statement)
    .filter((statement) => asList(statement.Action).includes('ssm:SendCommand'))
    .flatMap((statement) => asList(statement.Resource));
  if (!sameSet(sendResources, [nodeArn, documentArn]))
    problems.push(
      `${name}: ssm:SendCommand reaches more than the tagged node and the deploy document`,
    );
  problems.push(
    ...allowedStatements(name, policy, {
      'ssm:SendCommand': (resources, condition) =>
        (sameSet(resources, [documentArn]) && !condition) ||
        (sameSet(resources, [nodeArn]) &&
          sameSet(Object.keys(condition ?? {}), ['StringEquals']) &&
          condition.StringEquals['ssm:resourceTag/dormduri-deploy-target'] === target),
      'ssm:DescribeDocument': exactly([documentArn]),
      'ssm:ListCommands': anyResource,
      'ecr:DescribeImages': repositoryRule,
      // gh attestation verify reads the image manifest from the registry (D-WB3, D-WB4 allows read of the role's repositories).
      'ecr:GetAuthorizationToken': anyResource,
      'ecr:BatchGetImage': repositoryRule,
    }),
  );
  return problems;
}

export function hostTrustProblems(policy) {
  const statements = asList(policy.Statement);
  const [statement] = statements;
  const problems = [];
  if (statements.length !== 1 || statement.Principal?.Service !== 'ssm.amazonaws.com')
    problems.push('host trust: principal is not only ssm.amazonaws.com');
  if (!sameSet(statement?.Action, ['sts:AssumeRole']))
    problems.push('host trust: action is not only sts:AssumeRole');
  if (statement?.Condition?.StringEquals?.['aws:SourceAccount'] !== '<ACCOUNT_ID>')
    problems.push('host trust: aws:SourceAccount is not pinned');
  return problems;
}

export function hostPermissionProblems(
  policy,
  { name = 'host permissions', repositories = [...REPOSITORIES, ...API_REPOSITORIES] } = {},
) {
  const repositoryRule = exactly(repositoryArnsOf(repositories));
  return allowedStatements(name, policy, {
    'ecr:GetAuthorizationToken': anyResource,
    'ecr:BatchGetImage': repositoryRule,
    'ecr:GetDownloadUrlForLayer': repositoryRule,
  });
}

const sesArn = (resource) => `arn:aws:ses:${REGION}:<ACCOUNT_ID>:${resource}`;
const sesSendRoleArn = `arn:aws:iam::<ACCOUNT_ID>:role/${API_SES_SEND_ROLE}`;

// 발신 전용 role은 user host role 하나만 assume한다(account 전체·다른 principal·조건부 위임 없음).
export function sesSendTrustProblems(policy) {
  const statements = asList(policy.Statement);
  const [statement] = statements;
  const problems = [];
  if (
    statements.length !== 1 ||
    statement.Effect !== 'Allow' ||
    !sameSet(Object.keys(statement.Principal ?? {}), ['AWS']) ||
    !sameSet(statement.Principal.AWS, ['arn:aws:iam::<ACCOUNT_ID>:role/<USER_HOST_ROLE_NAME>'])
  )
    problems.push('ses send trust: principal is not only the user host role');
  if (!sameSet(statement?.Action, ['sts:AssumeRole']))
    problems.push('ses send trust: action is not only sts:AssumeRole');
  return problems;
}

// 발신은 `dormduri.com` From 주소와 구성 세트 하나로만(sandbox 수신 identity 확인 때문에 identity는 `*`, From 조건으로 좁힌다),
// 읽기는 배포 전 메일 설정 확인이 부르는 셋만.
export function sesSendPermissionProblems(policy) {
  const configurationSet = sesArn(`configuration-set/${SES_CONFIGURATION_SET}`);
  return allowedStatements('ses send permissions', policy, {
    'ses:SendEmail': (resources, condition) =>
      sameSet(resources, [configurationSet, sesArn('identity/*')]) &&
      sameSet(Object.keys(condition ?? {}), ['StringLike']) &&
      sameSet(Object.keys(condition.StringLike), ['ses:FromAddress']) &&
      condition.StringLike['ses:FromAddress'] === `*@${SES_FROM_DOMAIN}`,
    'ses:GetAccount': anyResource,
    'ses:GetConfigurationSet': exactly([configurationSet]),
    'ses:GetEmailIdentity': exactly([sesArn(`identity/${SES_FROM_DOMAIN}`)]),
  });
}

// host role의 SES 권한은 발신 전용 role assume 하나다(SES를 직접 부르지 않는다).
export function hostSesAssumeProblems(policy) {
  return allowedStatements('host ses assume', policy, {
    'sts:AssumeRole': exactly([sesSendRoleArn]),
  });
}

// host role은 user host 묶음 secret 셋만 읽는다. Secrets Manager가 이름 뒤에 붙이는 `-` + 6자 suffix만 `?`로 받는다
// (`*`이면 같은 접두의 다른 secret, RDS 관리 master secret까지 닿을 수 있다).
export function hostSecretProblems(policy, { name = 'host secrets', secrets = HOST_SECRETS } = {}) {
  const expected = secrets.map(
    (secret) => `arn:aws:secretsmanager:${REGION}:<ACCOUNT_ID>:secret:${secret}-??????`,
  );
  const problems = allowedStatements(name, policy, {
    'secretsmanager:GetSecretValue': exactly(expected),
  });
  for (const resource of asList(policy.Statement).flatMap((statement) =>
    asList(statement.Resource),
  ))
    if (resource.includes('*')) problems.push(`${name}: ${resource} has a * wildcard`);
  return problems;
}

// 관측 session document: AWS-StartPortForwardingSession과 같은 모양에서 host port를 하나로 고정한다. portNumber·host
// 매개변수가 없어 다른 port나 host 밖(RDS 등)으로 포워딩하지 못한다.
export function observabilityDocumentProblems(documentName, document) {
  const name = `observability forward document ${documentName}`;
  const port = OBSERVABILITY_FORWARD_DOCUMENTS[documentName];
  const problems = [];
  if (document.schemaVersion !== '1.0') problems.push(`${name}: schemaVersion is not 1.0`);
  if (document.sessionType !== 'Port') problems.push(`${name}: not a Port session`);
  if (!sameSet(Object.keys(document.parameters ?? {}), ['localPortNumber']))
    problems.push(`${name}: parameters are not only localPortNumber`);
  const properties = document.properties ?? {};
  if (
    !sameSet(Object.keys(properties), ['portNumber', 'type', 'localPortNumber']) ||
    properties.type !== 'LocalPortForwarding' ||
    properties.localPortNumber !== '{{ localPortNumber }}'
  )
    problems.push(`${name}: properties are not a local port forwarding`);
  if (properties.portNumber !== port) problems.push(`${name}: does not forward only port ${port}`);
  return problems;
}

export function observabilityForwardProblems(policy) {
  const name = 'observability forward permissions';
  const problems = [];
  const documentArns = Object.keys(OBSERVABILITY_FORWARD_DOCUMENTS).map(documentArnOf);
  const startResources = asList(policy.Statement)
    .filter((statement) => asList(statement.Action).includes('ssm:StartSession'))
    .flatMap((statement) => asList(statement.Resource));
  if (!sameSet(startResources, [nodeArn, ...documentArns]))
    problems.push(
      `${name}: ssm:StartSession reaches more than the user host and the observability documents`,
    );
  const documentChecked = (condition) =>
    condition?.BoolIfExists?.['ssm:SessionDocumentAccessCheck'] === 'true' &&
    sameSet(Object.keys(condition.BoolIfExists), ['ssm:SessionDocumentAccessCheck']);
  // 자기가 연 session만 끝내고 다시 잇는다(AWS 예시의 session-id tag 조건).
  const ownSessions = (resources, condition) =>
    sameSet(resources, ['arn:aws:ssm:*:*:session/*']) &&
    sameSet(Object.keys(condition ?? {}), ['StringEquals']) &&
    sameSet(Object.keys(condition.StringEquals), ['ssm:resourceTag/aws:ssmmessages:session-id']) &&
    condition.StringEquals['ssm:resourceTag/aws:ssmmessages:session-id'] === '${aws:userid}';
  problems.push(
    ...allowedStatements(name, policy, {
      'ssm:StartSession': (resources, condition) =>
        documentChecked(condition) &&
        ((sameSet(resources, documentArns) && sameSet(Object.keys(condition), ['BoolIfExists'])) ||
          (sameSet(resources, [nodeArn]) &&
            sameSet(Object.keys(condition), ['BoolIfExists', 'StringEquals']) &&
            sameSet(Object.keys(condition.StringEquals), [
              'ssm:resourceTag/dormduri-deploy-target',
            ]) &&
            condition.StringEquals['ssm:resourceTag/dormduri-deploy-target'] === USER_HOST_TARGET)),
      'ssm:DescribeInstanceInformation': anyResource,
      'ssm:TerminateSession': ownSessions,
      'ssm:ResumeSession': ownSessions,
      'ssmmessages:OpenDataChannel': ownSessions,
    }),
  );
  return problems;
}

export function lifecycleProblems(policy) {
  const problems = [];
  const rules = asList(policy.rules);
  const priorities = rules.map((rule) => rule.rulePriority);
  if (new Set(priorities).size !== priorities.length)
    problems.push('lifecycle: duplicate priority');
  for (const rule of rules) {
    if (rule.action?.type !== 'expire') problems.push(`lifecycle ${rule.rulePriority}: not expire`);
    const selection = rule.selection ?? {};
    if (selection.tagStatus === 'any')
      problems.push(`lifecycle ${rule.rulePriority}: selects every image`);
  }
  // Rollback 쌍은 deploy- tag로 남는다. ECR은 우선순위가 높은 규칙에 맞은 image를 낮은 규칙으로 만료하지 않으므로
  // deploy- 규칙이 가장 먼저 와야 sha-·untagged 규칙이 배포한 image를 지우지 않는다.
  const deployRule = rules.find((rule) =>
    asList(rule.selection?.tagPrefixList).includes('deploy-'),
  );
  if (deployRule?.selection?.countType !== 'imageCountMoreThan')
    problems.push('lifecycle: deploy- images are not kept by count');
  if (!(deployRule?.selection?.countNumber >= 2))
    problems.push('lifecycle: deploy- keeps fewer than the current and previous pair');
  if (deployRule && priorities.some((priority) => priority < deployRule.rulePriority))
    problems.push('lifecycle: deploy- rule is not the first rule');
  return problems;
}

export function readPolicyTemplates(repoRoot) {
  const directory = resolve(repoRoot, 'infra/aws/iam');
  const files = Object.fromEntries(
    readdirSync(directory)
      .filter((name) => name.endsWith('.json'))
      .map((name) => [`infra/aws/iam/${name}`, readFileSync(join(directory, name), 'utf8')]),
  );
  files['infra/aws/ecr/lifecycle-policy.json'] = readFileSync(
    resolve(repoRoot, 'infra/aws/ecr/lifecycle-policy.json'),
    'utf8',
  );
  const ssmDirectory = resolve(repoRoot, 'infra/aws/ssm');
  for (const name of readdirSync(ssmDirectory).filter((file) => file.endsWith('.json')))
    files[`infra/aws/ssm/${name}`] = readFileSync(join(ssmDirectory, name), 'utf8');
  return files;
}

export function checkPolicyTemplates(files) {
  const json = (path) => JSON.parse(files[`infra/aws/${path}`]);
  const expected = [
    'iam/api-deploy-role.permissions.json',
    'iam/api-deploy-role.trust.json',
    'iam/api-publish-role.permissions.json',
    'iam/api-publish-role.trust.json',
    'iam/api-ses-send-role.permissions.json',
    'iam/api-ses-send-role.trust.json',
    'iam/backoffice-deploy-role.permissions.json',
    'iam/backoffice-deploy-role.trust.json',
    'iam/backoffice-host-role.ecr-pull.json',
    'iam/backoffice-host-role.secrets-read.json',
    'iam/backoffice-publish-role.permissions.json',
    'iam/backoffice-publish-role.trust.json',
    'iam/deploy-role.permissions.json',
    'iam/deploy-role.trust.json',
    'iam/github-oidc-sub-template.json',
    'iam/host-role.ecr-pull.json',
    'iam/host-role.secrets-read.json',
    'iam/host-role.ses-assume.json',
    'iam/host-role.trust.json',
    'iam/observability-forward.permissions.json',
    'iam/publish-role.permissions.json',
    'iam/publish-role.trust.json',
    'ecr/lifecycle-policy.json',
    ...Object.keys(OBSERVABILITY_FORWARD_DOCUMENTS).map((document) => `ssm/${document}.json`),
  ].map((path) => `infra/aws/${path}`);
  if (!sameSet(Object.keys(files), expected)) {
    return [`policy files differ: ${Object.keys(files).sort().join(', ')}`];
  }
  return [
    ...Object.entries(files).flatMap(([name, source]) => identifierProblems(name, source)),
    ...oidcTrustProblems('publish', json('iam/publish-role.trust.json')),
    ...oidcTrustProblems('deploy', json('iam/deploy-role.trust.json')),
    ...subjectTemplateProblems(json('iam/github-oidc-sub-template.json')),
    ...publishPermissionProblems(json('iam/publish-role.permissions.json')),
    ...deployPermissionProblems(json('iam/deploy-role.permissions.json')),
    ...oidcTrustProblems('api-publish', json('iam/api-publish-role.trust.json')),
    ...oidcTrustProblems('api-deploy', json('iam/api-deploy-role.trust.json')),
    ...publishPermissionProblems(json('iam/api-publish-role.permissions.json'), {
      name: 'api publish permissions',
      repositories: API_REPOSITORIES,
    }),
    ...deployPermissionProblems(json('iam/api-deploy-role.permissions.json'), {
      name: 'api deploy permissions',
      repositories: API_REPOSITORIES,
      document: API_DEPLOY_DOCUMENT,
    }),
    ...oidcTrustProblems('backoffice-publish', json('iam/backoffice-publish-role.trust.json')),
    ...oidcTrustProblems('backoffice-deploy', json('iam/backoffice-deploy-role.trust.json')),
    ...publishPermissionProblems(json('iam/backoffice-publish-role.permissions.json'), {
      name: 'backoffice publish permissions',
      repositories: BACKOFFICE_REPOSITORIES,
    }),
    ...deployPermissionProblems(json('iam/backoffice-deploy-role.permissions.json'), {
      name: 'backoffice deploy permissions',
      repositories: BACKOFFICE_REPOSITORIES,
      document: BACKOFFICE_DEPLOY_DOCUMENT,
      target: BACKOFFICE_HOST_TARGET,
    }),
    ...hostPermissionProblems(json('iam/backoffice-host-role.ecr-pull.json'), {
      name: 'backoffice host permissions',
      repositories: BACKOFFICE_REPOSITORIES,
    }),
    ...hostSecretProblems(json('iam/backoffice-host-role.secrets-read.json'), {
      name: 'backoffice host secrets',
      secrets: BACKOFFICE_HOST_SECRETS,
    }),
    ...hostTrustProblems(json('iam/host-role.trust.json')),
    ...hostPermissionProblems(json('iam/host-role.ecr-pull.json')),
    ...hostSecretProblems(json('iam/host-role.secrets-read.json')),
    ...hostSesAssumeProblems(json('iam/host-role.ses-assume.json')),
    ...sesSendTrustProblems(json('iam/api-ses-send-role.trust.json')),
    ...sesSendPermissionProblems(json('iam/api-ses-send-role.permissions.json')),
    ...lifecycleProblems(json('ecr/lifecycle-policy.json')),
    ...Object.keys(OBSERVABILITY_FORWARD_DOCUMENTS).flatMap((document) =>
      observabilityDocumentProblems(document, json(`ssm/${document}.json`)),
    ),
    ...observabilityForwardProblems(json('iam/observability-forward.permissions.json')),
  ];
}
