// 공개 화면 읽기. 'steps'는 합계를 초당 10~50으로 다섯 번 올리며 정상 섞음을 함께 돌리고(D-LT11), 'quiet'는 다른 부하 없이 읽는다.
import exec from 'k6/execution';

import { PUBLIC_READ_STEPS } from '../stages.js';
import { commonOptions, get, run, sendEntrySignal, setPhase } from './client.js';
import { journey, spreadStart } from './journey.js';
import { member } from './members.js';
import { PUBLIC_PAGES, readsWhileBusy } from './public-reads.js';

const journeyUsers = Number(__ENV.LOAD_TEST_JOURNEY_USERS);
const stepSeconds = Math.floor(run.seconds / PUBLIC_READ_STEPS.length);
const duration = `${run.seconds}s`;

const steps = () =>
  Object.fromEntries(
    PUBLIC_READ_STEPS.map((rate, index) => [
      `pages_${rate}`,
      {
        executor: 'constant-arrival-rate',
        rate,
        timeUnit: '1s',
        duration: `${stepSeconds}s`,
        startTime: `${index * stepSeconds}s`,
        // 주소를 고르게 쓰도록 주소 수만큼 미리 띄운다.
        preAllocatedVUs: run.users,
        maxVUs: run.users * 2,
        gracefulStop: '10s',
        exec: 'pages',
      },
    ]),
  );

export const options = {
  ...commonOptions,
  scenarios:
    run.profile === 'quiet'
      ? { reads: { executor: 'constant-vus', vus: 1, duration, exec: 'reads' } }
      : {
          ...steps(),
          journey: {
            executor: 'constant-vus',
            vus: journeyUsers,
            duration,
            gracefulStop: '30s',
            exec: 'traffic',
          },
          members: {
            executor: 'constant-vus',
            vus: run.members,
            duration,
            gracefulStop: '30s',
            exec: 'stay',
          },
        },
};

export function pages() {
  setPhase(exec.scenario.name.replace('pages_', ''));
  const page = PUBLIC_PAGES[exec.scenario.iterationInTest % PUBLIC_PAGES.length];
  // 신호는 열린 화면이 보낸다.
  if (get(page, 'public-page').outcome === 'ok')
    sendEntrySignal('visited', page === '/' ? 'LANDING' : 'LEGAL');
}
export function traffic() {
  spreadStart(journeyUsers);
  journey();
}
export const stay = () => member(exec.scenario.iterationInTest);
export const reads = readsWhileBusy;
