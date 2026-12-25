import { Module } from '@nestjs/common';
import { PrismaModule } from '../platform/database/prisma.module.js';
import { RealtimeListenConnectionService } from './listen/realtime-listen-connection.service.js';
import {
  REALTIME_LISTEN_PORT,
  REALTIME_LISTEN_SESSION_PORT,
} from './listen/realtime-listen.port.js';
import { RealtimeModule } from './realtime.module.js';
import { RealtimeClusterAdapterService } from './transport/realtime-cluster-adapter.service.js';

/**
 * The instance's share of the realtime cluster: its one LISTEN connection and
 * the Socket.IO Postgres adapter on it. AppModule imports it for the IoAdapter; a domain module that wakes on a
 * NOTIFY imports it for `REALTIME_LISTEN_PORT`. It imports PrismaModule so the LISTEN connection starts after the
 * Prisma clients connect and both stop before they disconnect.
 */
@Module({
  imports: [PrismaModule, RealtimeModule],
  providers: [
    RealtimeListenConnectionService,
    { provide: REALTIME_LISTEN_PORT, useExisting: RealtimeListenConnectionService },
    { provide: REALTIME_LISTEN_SESSION_PORT, useExisting: RealtimeListenConnectionService },
    RealtimeClusterAdapterService,
  ],
  exports: [REALTIME_LISTEN_PORT, REALTIME_LISTEN_SESSION_PORT, RealtimeClusterAdapterService],
})
export class RealtimeClusterModule {}
