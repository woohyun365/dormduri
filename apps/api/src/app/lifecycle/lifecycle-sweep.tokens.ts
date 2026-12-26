import type { LifecycleBoundarySchedulePort } from './lifecycle-boundary-schedule.port.js';
import type { LifecycleSweepTaskPort } from './lifecycle-sweep-task.port.js';
import type { RetentionSweepTaskName } from './retention-sweep.types.js';
import type { SweepTask } from './sweep-task-runner.js';

export const LIFECYCLE_SWEEP_TASKS = Symbol('LIFECYCLE_SWEEP_TASKS');
export const LIFECYCLE_BOUNDARY_SCHEDULE = Symbol('LIFECYCLE_BOUNDARY_SCHEDULE');
export const RETENTION_SWEEP_TASKS = Symbol('RETENTION_SWEEP_TASKS');

export type LifecycleSweepTasksToken = typeof LIFECYCLE_SWEEP_TASKS;
export type LifecycleBoundaryScheduleToken = typeof LIFECYCLE_BOUNDARY_SCHEDULE;

export type LifecycleSweepTasksProviderValue = readonly LifecycleSweepTaskPort[];
export type LifecycleBoundaryScheduleProviderValue = LifecycleBoundarySchedulePort;
export type RetentionSweepTasksProviderValue = readonly SweepTask<RetentionSweepTaskName>[];
