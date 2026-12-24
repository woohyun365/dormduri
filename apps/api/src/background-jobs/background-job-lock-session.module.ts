import { Inject, Module } from '@nestjs/common';
import {
  REALTIME_LISTEN_SESSION_PORT,
  type RealtimeListenSessionPort,
} from '../realtime/listen/realtime-listen.port.js';
import { RealtimeClusterModule } from '../realtime/realtime-cluster.module.js';
import { BackgroundJobLockService } from './background-job-lock.service.js';
import { BackgroundJobsModule } from './background-jobs.module.js';

/**
 * Puts the background job lock on the session of the LISTEN connection. AppModule imports it, so BackgroundJobsModule
 * stays a leaf and the realtime platform does not know the jobs. Without this module the scheduled jobs never run.
 */
@Module({ imports: [BackgroundJobsModule, RealtimeClusterModule] })
export class BackgroundJobLockSessionModule {
  constructor(
    @Inject(REALTIME_LISTEN_SESSION_PORT) listen: RealtimeListenSessionPort,
    lock: BackgroundJobLockService,
  ) {
    listen.bindSessionOwner(lock);
  }
}
