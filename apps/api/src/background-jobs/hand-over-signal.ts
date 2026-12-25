import { ShutdownSignal, type INestApplicationContext } from '@nestjs/common';
import type { BackgroundJobLockService } from './background-job-lock.service.js';

/** A deploy sends it to the old API before it moves the traffic (infra/user-host/api/ssm/rollout.sh). */
const HAND_OVER_SIGNAL = 'SIGUSR2';

/**
 * Call it before the API serves: the default action of the signal ends the process. The shutdown hooks take every
 * signal unless told otherwise, and an API that shut down on the hand-over would drop the requests it still gets.
 */
export function listenToProcessSignals(
  app: INestApplicationContext,
  jobLock: Pick<BackgroundJobLockService, 'handOver'>,
): void {
  app.enableShutdownHooks(
    Object.values(ShutdownSignal).filter((signal) => String(signal) !== HAND_OVER_SIGNAL),
  );
  process.on(HAND_OVER_SIGNAL, () => void jobLock.handOver());
}
