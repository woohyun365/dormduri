// 비밀번호 시나리오와 비교 구간이 쓸 계정을 열린 가입 경로로 만든다. 번호와 회차 id로 주소와 비밀번호가 정해져 저장하지 않는다.
import exec from 'k6/execution';
import { sleep } from 'k6';

import { ACCOUNT_GAP_SECONDS } from '../stages.js';
import { commonOptions, createMember, poolMember, record, run } from './client.js';

export const options = {
  ...commonOptions,
  // 뒤 단계가 모두 이 계정을 쓴다. 1% 넘게 만들지 못하면 k6가 실패로 끝나 단계가 끝나지 않은 것이 된다.
  thresholds: {
    'outcome{operation:prepared,outcome:error}': [`count<=${run.accounts * 0.01}`],
  },
  scenarios: {
    accounts: {
      executor: 'shared-iterations',
      vus: run.users,
      iterations: run.accounts,
      // 메일 발송이 밀려도 끝까지 만들 만큼 넉넉히 둔다.
      maxDuration: '20m',
    },
  },
};

export default function accounts() {
  // 한꺼번에 보내지 않게 첫 요청을 간격 안에 고르게 흩는다.
  if (exec.vu.iterationInScenario === 0)
    sleep(((exec.vu.idInTest - 1) / run.users) * ACCOUNT_GAP_SECONDS);
  const startedAt = Date.now();
  record('prepared', createMember(poolMember(exec.scenario.iterationInTest)) ? 'ok' : 'error');
  const left = ACCOUNT_GAP_SECONDS * 1_000 - (Date.now() - startedAt);
  if (left > 0) sleep(left / 1_000);
}
