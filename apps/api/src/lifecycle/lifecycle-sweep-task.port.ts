import type { LifecycleSweepTaskName, LifecycleSweepTaskResults } from './lifecycle-sweep.types.js';
import type { SweepTask } from './sweep-task-runner.js';

export interface LifecycleSweepTaskPort<
  TName extends LifecycleSweepTaskName = LifecycleSweepTaskName,
> extends SweepTask<TName, LifecycleSweepTaskResults[TName]> {
  readonly order: number;
  run(now: Date): Promise<LifecycleSweepTaskResults[TName]>;
}
