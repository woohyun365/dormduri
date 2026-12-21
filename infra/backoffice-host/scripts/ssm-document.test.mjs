import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'vitest';

import {
  BOOTSTRAP_DOCUMENT_NAME,
  BOOTSTRAP_DOCUMENT_PATH,
  DEPLOY_DOCUMENT_NAME,
  DEPLOY_DOCUMENT_PATH,
  DOCUMENT_SIZE_LIMIT,
  expectedDocuments,
  OBSERVABILITY_CONFIG_DOCKERFILE_PATH,
  OBSERVABILITY_IMAGE_PINS_PATH,
  OWNER_RECOVERY_DOCUMENT_NAME,
  OWNER_RECOVERY_DOCUMENT_PATH,
} from './ssm-document.mjs';
import { externalImageReferences } from '../../user-host/scripts/ssm-document.mjs';

const repoRoot = resolve(import.meta.dirname, '../../..');

// document harness와 backoffice-cd의 hash 대조는 저장소에 든 생성본을 쓴다. 그래서 원본(script·lib·compose·Alloy·secret 설치기·
// mount 계약)만 고치고 생성본을 다시 만들지 않으면 리뷰한 원본과 host가 실행하는 본문이 갈린다. 이 test가 그 차이를 잡는다.
test('the committed backoffice documents are the generator output of their sources and fit the SSM size limit', () => {
  const documents = expectedDocuments(repoRoot);
  assert.deepEqual(
    documents.map(({ path }) => path).sort(),
    [BOOTSTRAP_DOCUMENT_PATH, DEPLOY_DOCUMENT_PATH, OWNER_RECOVERY_DOCUMENT_PATH].sort(),
  );
  // Systems Manager quotas, Documents: "Document size 64 KB per document".
  assert.equal(DOCUMENT_SIZE_LIMIT, 65536);
  for (const { path, text } of documents) {
    assert.equal(readFileSync(resolve(repoRoot, path), 'utf8'), text, `${path} is stale`);
    assert.ok(Buffer.byteLength(text) <= DOCUMENT_SIZE_LIMIT, `${path} size`);
  }
  assert.equal(DEPLOY_DOCUMENT_NAME, 'dormduri-backoffice-deploy');
  assert.equal(BOOTSTRAP_DOCUMENT_NAME, 'dormduri-backoffice-bootstrap-owner');
  assert.equal(OWNER_RECOVERY_DOCUMENT_NAME, 'dormduri-backoffice-owner-recovery');
});

// 앱 밖 owner 명령(OA-R14)은 두 동작과 email 하나만 받는다. 자유 명령이나 다른 입력 자리를 두지 않는다.
test('the owner recovery document takes only the two actions and one email', () => {
  const { parameters } = JSON.parse(
    readFileSync(resolve(repoRoot, OWNER_RECOVERY_DOCUMENT_PATH), 'utf8'),
  );
  assert.deepEqual(Object.keys(parameters).sort(), ['action', 'email']);
  assert.deepEqual(parameters.action.allowedValues, ['revoke-owner', 'issue-password-reset']);
  const email = new RegExp(parameters.email.allowedPattern, 'u');
  assert.match('owner@example.com', email);
  for (const value of [
    '',
    'owner',
    'owner@example.com; id',
    'owner@example.com\nid',
    '$(id)@example.com',
  ])
    assert.doesNotMatch(value, email, value);
  for (const parameter of Object.values(parameters))
    assert.equal(parameter.interpolationType, 'ENV_VAR');
});

// Alloy image 판과 설정은 백오피스 관측 설정 image가 싣는다. 생성본에는 외부 image 판이 없어 Renovate 관측 image PR이 생성본을
// 바꾸지 않는다(#1048, 저장소 구조 Phase S5b).
test('the backoffice documents carry no external image pin and the Alloy pin rides in the observability config image', () => {
  for (const { path } of expectedDocuments(repoRoot)) {
    const document = JSON.parse(readFileSync(resolve(repoRoot, path), 'utf8'));
    const body = document.mainSteps[0].inputs.runCommand.join('\n');
    assert.deepEqual(externalImageReferences(body), [], path);
    assert.doesNotMatch(body, /^ALLOY$/mu, `${path} embeds no Alloy config`);
  }
  const deploy = JSON.parse(readFileSync(resolve(repoRoot, DEPLOY_DOCUMENT_PATH), 'utf8'));
  assert.ok(deploy.parameters.backofficeObservabilityConfigDigest);
  assert.deepEqual(
    externalImageReferences(
      readFileSync(resolve(repoRoot, OBSERVABILITY_IMAGE_PINS_PATH), 'utf8'),
    ).map((reference) => reference.split(':')[0]),
    ['grafana/alloy'],
  );
  const dockerfile = readFileSync(resolve(repoRoot, OBSERVABILITY_CONFIG_DOCKERFILE_PATH), 'utf8');
  assert.match(dockerfile, /^FROM scratch$/mu);
  assert.match(dockerfile, /^COPY compose\.images\.yml \/dormduri-observability\/$/mu);
  assert.match(dockerfile, /^COPY config\.alloy \/dormduri-observability\/alloy\/$/mu);
});
