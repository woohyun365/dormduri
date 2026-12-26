import { Module, type DynamicModule, type ModuleMetadata } from '@nestjs/common';
import { RealtimeClusterModule } from '../realtime-cluster.module.js';
import { RealtimeModule } from '../realtime.module.js';
import {
  REALTIME_CONNECTION_LIFETIME_DEFAULTS,
  REALTIME_CONNECTION_LIFETIME_SETTINGS,
  RealtimeConnectionLifetimeService,
} from './realtime-connection-lifetime.service.js';

/**
 * Closes open connections whose session ended. The platform does not import the owner of sessions, so AppModule
 * passes the module that binds `REALTIME_CONNECTION_STANDING_PORT`.
 */
@Module({})
export class RealtimeConnectionLifetimeModule {
  static register(options: Required<Pick<ModuleMetadata, 'imports'>>): DynamicModule {
    return {
      module: RealtimeConnectionLifetimeModule,
      imports: [RealtimeModule, RealtimeClusterModule, ...options.imports],
      providers: [
        RealtimeConnectionLifetimeService,
        {
          provide: REALTIME_CONNECTION_LIFETIME_SETTINGS,
          useValue: REALTIME_CONNECTION_LIFETIME_DEFAULTS,
        },
      ],
    };
  }
}
