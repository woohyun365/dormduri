import assert from 'node:assert/strict';
import { test } from 'vitest';

import { renderStageRecord, lastBuildDeployRecord } from '../../release/scripts/release-record.mjs';
import { judgeSchemaGate } from './schema-gate.mjs';

const sha = 'a'.repeat(40);
const commit = (character) => character.repeat(40);
const digest = (character) => `sha256:${character.repeat(64)}`;
let created = 0;
// API 단계 기록 Release(실행 경로·동작만 바꾼다).
const apiRelease = (sourceCommit, { action = 'deploy', executionPath = 'build' } = {}) => {
  created += 1;
  const tag = `deploy-api-20261202-${executionPath === 'build' ? 'b' : ''}${created}`;
  return {
    tagName: tag,
    createdAt: `2026-12-02T${String(created).padStart(2, '0')}:00:00Z`,
    body: renderStageRecord({
      stage: 'api',
      action,
      releaseId: tag,
      sourceCommit,
      pair: { api: digest('1'), 'api-migrate': digest('2'), 'observability-config': digest('3') },
      sbom: { api: digest('4'), 'api-migrate': digest('5'), 'observability-config': digest('6') },
      executionPath,
      runUrl: 'https://github.com/woohyun365/dormduri/actions/runs/1',
      smoke: 'external smoke (serving): 21/21 passed',
      previousSafe: null,
      operator: 'woohyun365',
      collectedAt: '2026-12-02T00:00:00Z',
    }),
  };
};
// releases는 최신순(gh release list 순서)이다.
const judge = (releases, same) =>
  judgeSchemaGate({ sha, record: lastBuildDeployRecord(releases, 'api'), sameSchema: same });

test('a schema the last build path API deploy applied passes, a different one fails', () => {
  const releases = [apiRelease(commit('b'))];
  assert.equal(judge(releases, (other) => other === commit('b')).decision, 'pass');
  assert.equal(judge(releases, () => false).decision, 'fail');
});

// 같은 run의 api가 실패·거절·건너뜀이면 이 commit의 build 경로 기록이 없다. 앞선 기록의 schema가 다르면 멈춘다.
test('without a build path API deploy record of the schema the gate stops instead of waiting', () => {
  assert.equal(judge([], () => true).decision, 'fail', 'first deploy without an API record');
  const result = judge([apiRelease(commit('b'))], (other) => other === sha);
  assert.equal(result.decision, 'fail');
  assert.match(result.reason, /deploy the API stage of this commit first/u);
});

// rollback·dispatch 기록은 schema를 바꾸지 않아 세지 않는다(지금 규칙과 같음).
test('the newest build path deploy decides and rollback or dispatch records do not count', () => {
  const build = apiRelease(commit('b'));
  const rollback = apiRelease(commit('c'), { action: 'rollback', executionPath: 'dispatch' });
  const redeploy = apiRelease(commit('d'), { executionPath: 'dispatch' });
  const releases = [redeploy, rollback, build].sort((left, right) =>
    right.createdAt.localeCompare(left.createdAt),
  );
  assert.equal(judge(releases, (other) => other === commit('b')).decision, 'pass');
  assert.equal(judge(releases, (other) => other !== commit('b')).decision, 'fail');
  const newer = apiRelease(commit('e'));
  const withNewer = [newer, ...releases];
  assert.equal(
    judge(withNewer, (other) => other === commit('b')).decision,
    'fail',
    'an older build deploy with this schema does not pass after a newer one applied another',
  );
  assert.equal(judge(withNewer, (other) => other === commit('e')).decision, 'pass');
});

test('a run commit that is not a full SHA is refused', () => {
  const record = lastBuildDeployRecord([apiRelease(commit('b'))], 'api');
  assert.equal(judgeSchemaGate({ sha, record, sameSchema: () => true }).decision, 'pass');
  for (const value of ['main', 'a'.repeat(7), 'a'.repeat(39), 'a'.repeat(41), 'A'.repeat(40)])
    assert.equal(
      judgeSchemaGate({ sha: value, record, sameSchema: () => true }).decision,
      'fail',
      value,
    );
});
