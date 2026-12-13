import { Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import lifecycleConfig from './config/lifecycle.config.js';
import {
  LIFECYCLE_SWEEP_TASKS,
  RETENTION_SWEEP_TASKS,
  type LifecycleSweepTasksProviderValue,
  type RetentionSweepTasksProviderValue,
} from './lifecycle-sweep.tokens.js';

/**
 * Says at bootstrap which tasks `LIFECYCLE_SWEEP_DISABLED_TASKS` turned off, and which listed names match no
 * task of either sweep (a typo would otherwise leave the task running).
 */
@Injectable()
export class DisabledSweepTasksReporter implements OnApplicationBootstrap {
  private readonly logger = new Logger(DisabledSweepTasksReporter.name);

  constructor(
    @Inject(LIFECYCLE_SWEEP_TASKS)
    private readonly lifecycleTasks: LifecycleSweepTasksProviderValue,
    @Inject(RETENTION_SWEEP_TASKS)
    private readonly retentionTasks: RetentionSweepTasksProviderValue,
    @Inject(lifecycleConfig.KEY)
    private readonly lifecycleSettings: ConfigType<typeof lifecycleConfig>,
  ) {}

  onApplicationBootstrap() {
    const disabled = [...this.lifecycleSettings.disabledTasks];
    if (disabled.length === 0) {
      return;
    }
    const known = new Set<string>(
      [...this.lifecycleTasks, ...this.retentionTasks].map((task) => task.name),
    );
    const turnedOff = disabled.filter((name) => known.has(name));
    const unknown = disabled.filter((name) => !known.has(name));
    if (turnedOff.length > 0) {
      this.logger.warn(`Sweep tasks turned off: ${turnedOff.join(', ')}`);
    }
    if (unknown.length > 0) {
      this.logger.warn(`LIFECYCLE_SWEEP_DISABLED_TASKS names no sweep task: ${unknown.join(', ')}`);
    }
  }
}
