#!/usr/bin/env node
// backoffice-cd의 schema 순서 gate(backoffice-foundation D-BF16, umbrella D-SF15, 저장소 구조 계획 Phase S5b). 백오피스 API는
// migration을 실행하지 않으므로(D-SF5) 운영 DB schema는 api-cd가 적용한 것이다. build 경로 실행은 마지막으로 성공한 build 경로
// API 배포 기록(상위 배포 workflow가 부른 api-cd의 deploy Release, 실행 경로 줄 `build`)의 source commit의
// `packages/database/prisma`가 이 commit과 같을 때만 지나간다. 상위 배포 workflow가 api job 뒤에 backoffice job을 부르므로
// 기다리지 않고, 같은 run의 api가 실패·거절·건너뜀이어도 같은 규칙이다(그 commit의 schema를 적용한 build 경로 기록이 없으면
// 멈춘다). migration은 앞으로만 가므로(되돌리지 않음) API rollback·dispatch 기록은 schema를 바꾸지 않아 세지 않는다. 첫
// 배포도 같은 규칙이다(앞선 api-cd가 이 schema를 적용했어야 한다).
//
//   node infra/backoffice-host/scripts/schema-gate.mjs --sha=<이 실행 commit>
// 환경: GH_TOKEN(contents: read), GITHUB_REPOSITORY. 출력에는 tag·commit만 쓴다.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { lastBuildDeployRecord, readReleases } from '../../release/scripts/release-record.mjs';

export const SCHEMA_PATH = 'packages/database/prisma';
const COMMIT = /^[a-f0-9]{40}$/u;

// record: 마지막 build 경로 API deploy 기록(없으면 null). sameSchema(commit)는 그 commit의 schema 경로가 이 commit과 같은지다.
// 결과: { decision: 'pass' | 'fail', reason }.
export function judgeSchemaGate({ sha, record, sameSchema }) {
  if (!COMMIT.test(sha ?? ''))
    return { decision: 'fail', reason: 'the run commit is not a full SHA' };
  if (!record)
    return {
      decision: 'fail',
      reason: 'there is no build path API deploy record; deploy the API stage first',
    };
  if (sameSchema(record.sourceCommit))
    return {
      decision: 'pass',
      reason: `the last build path API deploy (commit ${record.sourceCommit}) applied the same ${SCHEMA_PATH}`,
    };
  return {
    decision: 'fail',
    reason: `the last build path API deploy (commit ${record.sourceCommit}) applied a different ${SCHEMA_PATH}; deploy the API stage of this commit first`,
  };
}

function sameSchemaAs(sha) {
  return (other) => {
    if (!COMMIT.test(other ?? '')) return false;
    const result = spawnSync('git', ['diff', '--quiet', other, sha, '--', SCHEMA_PATH]);
    if (result.status === 0) return true;
    if (result.status === 1) return false;
    throw new Error(`could not compare ${SCHEMA_PATH} with commit ${other}`);
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const sha = process.argv.find((value) => value.startsWith('--sha='))?.slice('--sha='.length);
  const record = lastBuildDeployRecord(readReleases({ stage: 'api' }), 'api');
  const result = judgeSchemaGate({ sha, record, sameSchema: sameSchemaAs(sha) });
  console.log(`${result.decision}: ${result.reason}`);
  process.exit(result.decision === 'pass' ? 0 : 1);
}
