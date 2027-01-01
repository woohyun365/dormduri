#!/usr/bin/env node
// user host SSM Command document 다섯(schema 2.2)을 만든다: 배포 둘(D-AB11)과 Owner만 보내는 셋(합성 계정 one-off(auth e2e
// verification D-AEV5), API secret 설치 도구, SES 발신 credential 갱신).
// - `dormduri-web-deploy`: infra/user-host/ssm/deploy.sh + lib.sh + rollout.sh(Web container 바꾸기) + infra/user-host/compose.yml(web 묶음
//   조각)
// - `dormduri-api-deploy`: infra/user-host/api/ssm/deploy-api.sh + rollout.sh(API container 바꾸기) + 같은 lib.sh +
//   infra/user-host/api/compose.yml(API 묶음 조각). host에 깔린 secret 설치 도구 둘의 sha256을 담아 다르면 멈춘다
// - `dormduri-api-host-tools`: infra/user-host/api/host-tools/host-tools.sh + secret_bundle.py +
//   apps/api/docker/secret-mount.contract.json(두 파일을 원본 바이트 그대로 host에 설치한다, Owner만 보낸다)
// - `dormduri-api-synthetic-account`: infra/user-host/api/ssm/synthetic-account.sh + 같은 lib.sh(지금 API 기록의 조각으로
//   `synthetic-account` one-off를 실행한다)
// - `dormduri-api-ses-credentials`: infra/user-host/api/ses-credentials/ses-credentials.sh + ses-credentials-refresh.sh(API SES 발신
//   credential 갱신 script와 systemd timer를 설치하고 한 번 갱신한다, Owner만 보낸다)
// 결과 JSON은 tracked 파일이고 그 바이트의 sha256이 AWS document Hash와 같다. CD는 배포 전에 배포 document의 AWS document
// Hash와 이 파일의 sha256을 대조한다(합성 계정 document는 Owner가 보내기 전에 같은 대조를 한다, runbook). document 생성·갱신은 Owner가 한다(CD role에는 갱신 권한이 없다). 본문의 `documentSource`는 원본 파일들의
// sha256이라 host release 기록이 어느 원본으로 띄웠는지 남긴다. Systems Manager document 크기 한도는 64 KB다(AWS General
// Reference, Systems Manager quotas "Document size"). 본문에는 원본의 주석 줄을 담지 않는다(stripCommentLines, 한도 안에 두려고).
// 설명은 저장소 원본이 소유한다.
//
//   node infra/user-host/scripts/ssm-document.mjs          # 파일 다섯을 다시 쓴다
//   node infra/user-host/scripts/ssm-document.mjs --check  # 파일이 원본과 같은지만 본다
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultRepoRoot = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
export const DOCUMENT_NAME = 'dormduri-web-deploy';
export const DOCUMENT_PATH = 'infra/user-host/ssm/dormduri-web-deploy.json';
export const SCRIPT_PATH = 'infra/user-host/ssm/deploy.sh';
export const ROLLOUT_PATH = 'infra/user-host/ssm/rollout.sh';
export const LIB_PATH = 'infra/user-host/ssm/lib.sh';
export const COMPOSE_PATH = 'infra/user-host/compose.yml';
export const API_DOCUMENT_NAME = 'dormduri-api-deploy';
export const API_DOCUMENT_PATH = 'infra/user-host/api/ssm/dormduri-api-deploy.json';
export const API_SCRIPT_PATH = 'infra/user-host/api/ssm/deploy-api.sh';
export const API_ROLLOUT_PATH = 'infra/user-host/api/ssm/rollout.sh';
export const API_COMPOSE_PATH = 'infra/user-host/api/compose.yml';
export const SECRET_BUNDLE_PATH = 'infra/user-host/api/ssm/secret_bundle.py';
export const SECRET_CONTRACT_PATH = 'apps/api/docker/secret-mount.contract.json';
export const HOST_TOOLS_DOCUMENT_NAME = 'dormduri-api-host-tools';
export const HOST_TOOLS_DOCUMENT_PATH =
  'infra/user-host/api/host-tools/dormduri-api-host-tools.json';
export const HOST_TOOLS_SCRIPT_PATH = 'infra/user-host/api/host-tools/host-tools.sh';
export const SYNTHETIC_ACCOUNT_DOCUMENT_NAME = 'dormduri-api-synthetic-account';
export const SYNTHETIC_ACCOUNT_DOCUMENT_PATH =
  'infra/user-host/api/ssm/dormduri-api-synthetic-account.json';
export const SYNTHETIC_ACCOUNT_SCRIPT_PATH = 'infra/user-host/api/ssm/synthetic-account.sh';
export const SES_CREDENTIALS_DOCUMENT_NAME = 'dormduri-api-ses-credentials';
export const SES_CREDENTIALS_DOCUMENT_PATH =
  'infra/user-host/api/ses-credentials/dormduri-api-ses-credentials.json';
export const SES_CREDENTIALS_SCRIPT_PATH = 'infra/user-host/api/ses-credentials/ses-credentials.sh';
export const SES_CREDENTIALS_REFRESH_PATH =
  'infra/user-host/api/ses-credentials/ses-credentials-refresh.sh';
export const SYNTHETIC_ACCOUNT_ACTIONS = Object.freeze(['create', 'reset-password']);
// create는 slot 넷 가운데 하나, reset-password는 none(주소로 계정을 찾는다).
export const SYNTHETIC_ACCOUNT_SLOTS = Object.freeze([
  'web-smoke',
  'api-smoke',
  'cron',
  'owner-check',
  'none',
]);
// 주소 label은 Owner의 무작위 20~32자(공개된 주소 형식으로 계정을 잠그지 못하게), hash는 지금 Auth 인자의 argon2id.
export const SYNTHETIC_ACCOUNT_EMAIL_PATTERN =
  '^success\\+[a-z0-9-]{20,32}@simulator\\.amazonses\\.com$';
export const SYNTHETIC_ACCOUNT_HASH_PATTERN =
  '^\\$argon2id\\$v=19\\$m=19456,t=2,p=1\\$[A-Za-z0-9+/]{22}\\$[A-Za-z0-9+/]{43}$';
export const DIGEST_PATTERN = '^sha256:[a-f0-9]{64}$';
export const ACTIONS = Object.freeze(['deploy', 'rollback', 'maintenance']);
export const DOCUMENT_SIZE_LIMIT = 64 * 1024;
const SOURCE_MARKER = '__DOCUMENT_SOURCE_SHA256__';

export function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

// 본문에 담는 원본에서 주석만 있는 줄을 뺀다(shell·Python·YAML의 `#` 줄). shebang(`#!`)과 생성기 marker(`#__NAME__`)는 남긴다.
// 원본에는 heredoc·여러 줄 문자열 안에 `#`로 시작하는 내용 줄이 없다(ssm-document.test.mjs가 원본별로 고정한다).
export function stripCommentLines(text) {
  return text
    .split('\n')
    .filter((line) => !/^\s*#(?!!|__[A-Z_]+__$)/u.test(line))
    .join('\n');
}

// 한 줄 marker를 heredoc 본문으로 바꾼다. 본문에 heredoc 종료 줄이 있으면 뜻이 바뀌므로 거부한다(백오피스 document 생성기도 쓴다).
export function embed(body, marker, content, terminator) {
  if (body.split(marker).length !== 2) throw new Error(`${marker} marker must appear exactly once`);
  const text = content.replace(/\n+$/u, '');
  if (terminator && text.split('\n').some((line) => line.trim() === terminator)) {
    throw new Error(`${marker} content contains the heredoc terminator line ${terminator}`);
  }
  return body.replace(marker, () => text);
}

// 본문의 외부 image 참조(`<이름>:<tag>@sha256:…`, `${…}` 보간 밖의 `image:` 값). 배포 document는 image 판을 담지 않는다:
// 관측 image 판은 관측 설정 image의 판 조각이 싣고 앱 image는 digest parameter로 받는다(저장소 구조 Phase S5b). 판을 document에
// 두면 Renovate image PR이 생성본을 다시 만들지 않아 static gate에서 실패한다(#1048).
export function externalImageReferences(body) {
  const references = new Set();
  for (const match of body.matchAll(/[a-z0-9][a-z0-9._/-]*:[A-Za-z0-9._-]+@sha256:[a-f0-9]{64}/gu))
    references.add(match[0]);
  for (const match of body.matchAll(/^\s*image:\s*(\S+)/gmu))
    if (!/^['"]?\$\{/u.test(match[1])) references.add(match[1]);
  return [...references].sort();
}

export function finish(body, sources) {
  if (body.split(SOURCE_MARKER).length !== 2)
    throw new Error('document source marker must appear exactly once');
  const source = sha256(JSON.stringify(sources));
  const text = body.replace(SOURCE_MARKER, source).replace(/\n+$/u, '');
  if (text.includes('{{') || text.includes('}}'))
    throw new Error('document body contains SSM parameter syntax');
  return text;
}

// `indent`는 생성본 JSON의 들여쓰기다. 본문 줄마다 그 다섯 배의 공백이 크기 한도에 들어가므로 큰 API document는 1을 쓴다.
function documentJson({ description, digests, body, indent = 2 }) {
  const digest = {
    type: 'String',
    interpolationType: 'ENV_VAR',
    allowedPattern: DIGEST_PATTERN,
  };
  const document = {
    schemaVersion: '2.2',
    description,
    parameters: {
      action: {
        type: 'String',
        description: 'deploy | rollback | maintenance',
        interpolationType: 'ENV_VAR',
        allowedValues: [...ACTIONS],
      },
      ...Object.fromEntries(
        Object.entries(digests).map(([name, text]) => [name, { ...digest, description: text }]),
      ),
    },
    mainSteps: [
      {
        action: 'aws:runShellScript',
        name: 'deploy',
        precondition: { StringEquals: ['platformType', 'Linux'] },
        inputs: { timeoutSeconds: '900', runCommand: body.split('\n') },
      },
    ],
  };
  const json = `${JSON.stringify(document, null, indent)}\n`;
  if (Buffer.byteLength(json) > DOCUMENT_SIZE_LIMIT)
    throw new Error(`document is larger than ${DOCUMENT_SIZE_LIMIT} bytes`);
  return json;
}

export function buildDocument({ script, lib, rollout = '', compose }) {
  let body = embed(stripCommentLines(script), '#__USER_HOST_LIB__', stripCommentLines(lib));
  if (rollout) body = embed(body, '#__WEB_ROLLOUT__', stripCommentLines(rollout));
  if (body.includes('#__WEB_ROLLOUT__')) throw new Error('#__WEB_ROLLOUT__ source is missing');
  body = embed(body, '#__COMPOSE_YML__', stripCommentLines(compose), 'COMPOSE');
  return documentJson({
    description:
      'dormduri Web bundle deploy: deploy, rollback or maintenance with a digest pair. No free-form commands.',
    digests: {
      webDigest: 'dormduri/web image digest (sha256:...)',
      ingressDigest: 'dormduri/ingress image digest (sha256:...)',
    },
    body: finish(body, { script, lib, rollout, compose }),
  });
}

// secret 설치 도구 두 파일의 sha256 자리를 채운다. 설치 document가 원본 바이트 그대로 쓰므로 host 파일의 sha256이 저장소 파일의 것이다.
function withToolDigests(body, { secretBundle, contract }) {
  const filled = embed(body, '__SECRET_BUNDLE_SHA256__', sha256(secretBundle));
  return embed(filled, '__SECRET_CONTRACT_SHA256__', sha256(contract));
}

export function buildApiDocument({ script, lib, rollout = '', compose, secretBundle, contract }) {
  let body = embed(stripCommentLines(script), '#__USER_HOST_LIB__', stripCommentLines(lib));
  if (rollout) body = embed(body, '#__API_ROLLOUT__', stripCommentLines(rollout));
  if (body.includes('#__API_ROLLOUT__')) throw new Error('#__API_ROLLOUT__ source is missing');
  body = embed(body, '#__COMPOSE_YML__', stripCommentLines(compose), 'COMPOSE');
  body = withToolDigests(body, { secretBundle, contract });
  return documentJson({
    description:
      'dormduri API bundle deploy: deploy, rollback or maintenance with the API image digests. No free-form commands.',
    digests: {
      apiDigest: 'dormduri/api image digest (sha256:...)',
      apiMigrateDigest: 'dormduri/api-migrate image digest (sha256:...)',
      observabilityConfigDigest: 'dormduri/observability-config image digest (sha256:...)',
    },
    body: finish(body, { script, lib, rollout, compose, secretBundle, contract }),
    indent: 1,
  });
}

const read = (repoRoot, path) => readFileSync(resolve(repoRoot, path), 'utf8');

export function buildSyntheticAccountDocument({ script, lib }) {
  const body = embed(stripCommentLines(script), '#__USER_HOST_LIB__', stripCommentLines(lib));
  const document = {
    schemaVersion: '2.2',
    description:
      'dormduri synthetic account one-off: create a synthetic account or rotate its password hash. Owner only; no free-form commands.',
    parameters: {
      action: {
        type: 'String',
        description: 'create | reset-password',
        interpolationType: 'ENV_VAR',
        allowedValues: [...SYNTHETIC_ACCOUNT_ACTIONS],
      },
      slot: {
        type: 'String',
        description: 'create: web-smoke | api-smoke | cron | owner-check; reset-password: none',
        interpolationType: 'ENV_VAR',
        allowedValues: [...SYNTHETIC_ACCOUNT_SLOTS],
      },
      email: {
        type: 'String',
        description: 'SES mailbox simulator success address with the random label',
        interpolationType: 'ENV_VAR',
        allowedPattern: SYNTHETIC_ACCOUNT_EMAIL_PATTERN,
      },
      passwordHash: {
        type: 'String',
        description:
          'argon2id hash from the synthetic account CLI hash command (never the password)',
        interpolationType: 'ENV_VAR',
        allowedPattern: SYNTHETIC_ACCOUNT_HASH_PATTERN,
      },
    },
    mainSteps: [
      {
        action: 'aws:runShellScript',
        name: 'syntheticAccount',
        precondition: { StringEquals: ['platformType', 'Linux'] },
        inputs: {
          timeoutSeconds: '300',
          runCommand: finish(body, { script, lib }).split('\n'),
        },
      },
    ],
  };
  const json = `${JSON.stringify(document, null, 2)}\n`;
  if (Buffer.byteLength(json) > DOCUMENT_SIZE_LIMIT)
    throw new Error(`document is larger than ${DOCUMENT_SIZE_LIMIT} bytes`);
  return json;
}

// 파라미터 없는 Owner 전용 설치 document(schema 2.2).
function ownerDocumentJson({ description, name, body }) {
  const document = {
    schemaVersion: '2.2',
    description,
    mainSteps: [
      {
        action: 'aws:runShellScript',
        name,
        precondition: { StringEquals: ['platformType', 'Linux'] },
        inputs: { timeoutSeconds: '120', runCommand: body.split('\n') },
      },
    ],
  };
  const json = `${JSON.stringify(document, null, 2)}\n`;
  if (Buffer.byteLength(json) > DOCUMENT_SIZE_LIMIT)
    throw new Error(`document is larger than ${DOCUMENT_SIZE_LIMIT} bytes`);
  return json;
}

// API secret 설치 도구(파라미터 없음). 원본 끝은 줄바꿈 하나여야 heredoc이 같은 바이트를 쓴다.
export function buildHostToolsDocument({ script, secretBundle, contract }) {
  for (const text of [secretBundle, contract])
    if (!/[^\n]\n$/u.test(text)) throw new Error('a host tool must end with exactly one newline');
  let body = withToolDigests(stripCommentLines(script), { secretBundle, contract });
  body = embed(body, '#__SECRET_BUNDLE_PY__', secretBundle, 'PY');
  body = embed(body, '#__SECRET_CONTRACT_JSON__', contract, 'JSON');
  return ownerDocumentJson({
    description:
      'dormduri API deploy host tools: install the secret installer and its contract. Owner only; no parameters.',
    name: 'hostTools',
    body: finish(body, { script, secretBundle, contract }),
  });
}

// API SES 발신 credential 갱신 설치(파라미터 없음). 갱신 script는 그대로 heredoc에 담아 host가 timer로 부른다.
export function buildSesCredentialsDocument({ script, refresh }) {
  const body = embed(
    stripCommentLines(script),
    '#__SES_CREDENTIALS_REFRESH_SH__',
    stripCommentLines(refresh),
    'SH',
  );
  return ownerDocumentJson({
    description:
      'dormduri API SES sending credential refresh: install the refresh script and its systemd timer, then refresh once. Owner only; no parameters.',
    name: 'sesCredentials',
    body: finish(body, { script, refresh }),
  });
}

export function readSources(repoRoot = defaultRepoRoot) {
  return {
    script: read(repoRoot, SCRIPT_PATH),
    lib: read(repoRoot, LIB_PATH),
    rollout: read(repoRoot, ROLLOUT_PATH),
    compose: read(repoRoot, COMPOSE_PATH),
  };
}

export function readApiSources(repoRoot = defaultRepoRoot) {
  return {
    script: read(repoRoot, API_SCRIPT_PATH),
    lib: read(repoRoot, LIB_PATH),
    rollout: read(repoRoot, API_ROLLOUT_PATH),
    compose: read(repoRoot, API_COMPOSE_PATH),
    secretBundle: read(repoRoot, SECRET_BUNDLE_PATH),
    contract: read(repoRoot, SECRET_CONTRACT_PATH),
  };
}

export function readHostToolsSources(repoRoot = defaultRepoRoot) {
  return {
    script: read(repoRoot, HOST_TOOLS_SCRIPT_PATH),
    secretBundle: read(repoRoot, SECRET_BUNDLE_PATH),
    contract: read(repoRoot, SECRET_CONTRACT_PATH),
  };
}

export function readSesCredentialsSources(repoRoot = defaultRepoRoot) {
  return {
    script: read(repoRoot, SES_CREDENTIALS_SCRIPT_PATH),
    refresh: read(repoRoot, SES_CREDENTIALS_REFRESH_PATH),
  };
}

export function readSyntheticAccountSources(repoRoot = defaultRepoRoot) {
  return {
    script: read(repoRoot, SYNTHETIC_ACCOUNT_SCRIPT_PATH),
    lib: read(repoRoot, LIB_PATH),
  };
}

export function expectedDocuments(repoRoot = defaultRepoRoot) {
  return [
    { path: DOCUMENT_PATH, text: buildDocument(readSources(repoRoot)) },
    { path: API_DOCUMENT_PATH, text: buildApiDocument(readApiSources(repoRoot)) },
    {
      path: HOST_TOOLS_DOCUMENT_PATH,
      text: buildHostToolsDocument(readHostToolsSources(repoRoot)),
    },
    {
      path: SYNTHETIC_ACCOUNT_DOCUMENT_PATH,
      text: buildSyntheticAccountDocument(readSyntheticAccountSources(repoRoot)),
    },
    {
      path: SES_CREDENTIALS_DOCUMENT_PATH,
      text: buildSesCredentialsDocument(readSesCredentialsSources(repoRoot)),
    },
  ];
}

function isDirectExecution() {
  return process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
}

if (isDirectExecution()) {
  let stale = false;
  for (const { path, text } of expectedDocuments()) {
    const target = resolve(defaultRepoRoot, path);
    if (process.argv.includes('--check')) {
      let actual = '';
      try {
        actual = readFileSync(target, 'utf8');
      } catch {
        // 없는 파일은 아래에서 stale로 센다.
      }
      if (actual !== text) {
        console.error(`${path} is stale. Run: node infra/user-host/scripts/ssm-document.mjs`);
        stale = true;
      } else console.log(`${path} is current (sha256 ${sha256(actual)}).`);
    } else {
      writeFileSync(target, text);
      console.log(`Wrote ${path} (sha256 ${sha256(text)}).`);
    }
  }
  if (stale) process.exit(1);
}
