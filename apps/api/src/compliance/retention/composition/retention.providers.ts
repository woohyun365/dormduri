import type { Provider } from '@nestjs/common';
import { RetentionSweepService } from '../application/retention-sweep.service.js';
import { RETENTION_SWEEP_PORT } from '../application/ports/retention-sweep.port.js';
import { RetentionObservabilityService } from '../observability/retention-observability.service.js';
import { AccountIdentifierSourceRegistry } from '../retained-identities/account-identifier-source.port.js';
import { RetentionTargetHandlerRegistry } from './retention-target-handler.registry.js';

export const RETENTION_SWEEP_PROVIDERS: Provider[] = [
  RetentionSweepService,
  {
    provide: RETENTION_SWEEP_PORT,
    useExisting: RetentionSweepService,
  },
];

export const RETENTION_PROVIDERS: Provider[] = [
  RetentionTargetHandlerRegistry,
  AccountIdentifierSourceRegistry,
  RetentionObservabilityService,
  ...RETENTION_SWEEP_PROVIDERS,
];
