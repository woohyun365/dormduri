import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';

/**
 * Runs one task on a timer inside the one backoffice API instance: the first run after
 * `firstRunDelayMs`, then every `intervalMs`. A run never overlaps the previous one in this
 * process, a failed run waits for the next tick (the task records its own failure), and shutdown
 * waits for the run in flight.
 */
export class IntervalJob implements OnApplicationBootstrap, OnModuleDestroy {
  private interval: NodeJS.Timeout | null = null;
  private firstRun: NodeJS.Timeout | null = null;
  private running: Promise<unknown> | null = null;

  constructor(
    private readonly task: () => Promise<unknown>,
    private readonly options: {
      readonly enabled: boolean;
      readonly intervalMs: number;
      readonly firstRunDelayMs: number;
    },
  ) {}

  onApplicationBootstrap(): void {
    if (!this.options.enabled) {
      return;
    }
    this.firstRun = setTimeout(() => void this.tick(), this.options.firstRunDelayMs);
    this.firstRun.unref();
    this.interval = setInterval(() => void this.tick(), this.options.intervalMs);
    this.interval.unref();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.firstRun) {
      clearTimeout(this.firstRun);
    }
    if (this.interval) {
      clearInterval(this.interval);
    }
    await this.running;
  }

  async tick(): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = this.task().catch(() => undefined);
    try {
      await this.running;
    } finally {
      this.running = null;
    }
  }
}
