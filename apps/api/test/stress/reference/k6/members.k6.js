// 회원만 두는 단계. 부하 도중 실행기가 API를 바꾸고, 회원은 연결을 이어 가거나 다시 붙는다.
import exec from 'k6/execution';

import { commonOptions, run } from './client.js';
import { member } from './members.js';

export const options = {
  ...commonOptions,
  scenarios: {
    members: {
      executor: 'constant-vus',
      vus: run.members,
      duration: `${run.seconds}s`,
      gracefulStop: '30s',
      exec: 'stay',
    },
  },
};

export const stay = () => member(exec.vu.idInTest - 1);
