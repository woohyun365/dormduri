// 정상 섞음 단계. profile이 'without-hash'면 기준 5의 비교 구간이다.
import { commonOptions, run } from './client.js';
import { journey, journeyWithoutHash, spreadStart } from './journey.js';
import { readsWhileBusy } from './public-reads.js';

const duration = `${run.seconds}s`;

export const options = {
  ...commonOptions,
  scenarios: {
    journey: {
      executor: 'constant-vus',
      vus: run.users,
      duration,
      gracefulStop: '30s',
      exec: 'traffic',
    },
    reads: { executor: 'constant-vus', vus: 1, duration, gracefulStop: '5s', exec: 'reads' },
  },
};

export function traffic() {
  spreadStart(run.users);
  if (run.profile === 'without-hash') journeyWithoutHash();
  else journey();
}
export const reads = readsWhileBusy;
