import { RETENTION_SWEEP_PORT } from '../application/ports/retention-sweep.port.js';
import { RetentionTargetHandlerRegistry } from './retention-target-handler.registry.js';
import { RETENTION_OBSERVABILITY_PORT } from './retention.tokens.js';

export const RETENTION_EXPORTS = [
  RETENTION_SWEEP_PORT,
  RETENTION_OBSERVABILITY_PORT,
  RetentionTargetHandlerRegistry,
];
