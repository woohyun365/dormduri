import { registerAs } from '@nestjs/config';
import {
  readBooleanEnv,
  readNumberEnv,
  readStringEnv,
} from '#platform/config/environment/env.helpers.js';

const nodeEnv = process.env.NODE_ENV?.trim() || 'development';

export const DEFAULT_LIFECYCLE_SWEEP_ENABLED = nodeEnv !== 'test';
export const DEFAULT_LIFECYCLE_SWEEP_INTERVAL_MS =
  nodeEnv === 'production' ? 5 * 60 * 1000 : 60 * 1000;

/** Task names, comma-separated, of either sweep. Unknown names are logged at bootstrap and ignored. */
export function parseDisabledSweepTasks(raw: string): ReadonlySet<string> {
  return new Set(
    raw
      .split(',')
      .map((name) => name.trim())
      .filter((name) => name !== ''),
  );
}

export default registerAs('lifecycle', () => ({
  // Turns both the lifecycle sweep and the retention sweep on or off.
  sweepEnabled: readBooleanEnv(
    process.env,
    'LIFECYCLE_SWEEP_ENABLED',
    DEFAULT_LIFECYCLE_SWEEP_ENABLED,
  ),
  sweepIntervalMs: readNumberEnv(
    process.env,
    'LIFECYCLE_SWEEP_INTERVAL_MS',
    DEFAULT_LIFECYCLE_SWEEP_INTERVAL_MS,
    { min: 1_000 },
  ),
  // Stops a task without a code change: one compose env line and an API deploy.
  disabledTasks: parseDisabledSweepTasks(
    readStringEnv(process.env, 'LIFECYCLE_SWEEP_DISABLED_TASKS', ''),
  ),
}));
