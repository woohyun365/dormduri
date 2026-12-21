// 비밀번호 시나리오와 비교 구간이 쓸 계정을 열린 가입 경로로 만든다. 번호와 회차 id로 주소와 비밀번호가 정해져 저장하지 않는다.
import exec from 'k6/execution';
import { sleep } from 'k6';

import { commonOptions, createMember, poolMember, record, run } from './client.js';

/** 한 주소의 code 확인이 60초에 5번을 넘지 않는 간격. */
const GAP_SECONDS = 13;

export const options = {
  ...commonOptions,
  scenarios: {
    accounts: {
      executor: 'shared-iterations',
      vus: run.users,
      iterations: run.accounts,
      // 발송기가 초당 약 3.5통이라 8분 안팎이다.
      maxDuration: '20m',
    },
  },
};

export default function accounts() {
  // 한꺼번에 보내지 않게 첫 요청을 간격 안에 고르게 흩는다.
  if (exec.vu.iterationInScenario === 0) sleep(((exec.vu.idInTest - 1) / run.users) * GAP_SECONDS);
  const startedAt = Date.now();
  record('prepared', createMember(poolMember(exec.scenario.iterationInTest)) ? 'ok' : 'error');
  const left = GAP_SECONDS * 1_000 - (Date.now() - startedAt);
  if (left > 0) sleep(left / 1_000);
}
