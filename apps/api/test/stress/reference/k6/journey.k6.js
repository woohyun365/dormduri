// 정상 부하 단계. 한 scenario 안에서 번호로 역할을 나눈다: 가입하는 사람, 회원(섞음), 공개 읽기 하나. scenario를 나누면 번호가 어떻게 나뉘는지
// 정해지지 않아 주소마다의 한도 계산이 맞지 않는다. profile이 'without-hash'면 기준 5의 비교 구간이다.
import exec from 'k6/execution';

import { commonOptions, run } from './client.js';
import { journey, journeyWithoutHash, spreadStart } from './journey.js';
import { member } from './members.js';
import { readsWhileBusy } from './public-reads.js';

export const options = {
  ...commonOptions,
  scenarios: {
    journey: {
      executor: 'constant-vus',
      vus: run.users + run.members + 1,
      duration: `${run.seconds}s`,
      gracefulStop: '30s',
      exec: 'traffic',
    },
  },
};

export function traffic() {
  const place = exec.vu.idInTest - 1;
  if (place >= run.users + run.members) return readsWhileBusy();
  if (place >= run.users) return member(place - run.users);
  spreadStart(run.users);
  return run.profile === 'without-hash' ? journeyWithoutHash() : journey();
}
