import { RETENTION_SWEEP_PORT } from '../application/ports/retention-sweep.port.js';
import { AccountIdentifierSourceRegistry } from '../retained-identities/account-identifier-source.port.js';
import { RetentionTargetHandlerRegistry } from './retention-target-handler.registry.js';

export const RETENTION_EXPORTS = [
  RETENTION_SWEEP_PORT,
  RetentionTargetHandlerRegistry,
  AccountIdentifierSourceRegistry,
];
