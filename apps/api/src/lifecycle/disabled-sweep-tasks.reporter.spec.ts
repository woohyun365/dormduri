import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseDisabledSweepTasks } from './config/lifecycle.config.js';
import { DisabledSweepTasksReporter } from './disabled-sweep-tasks.reporter.js';

function report(disabled: string) {
  const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  new DisabledSweepTasksReporter(
    [{ name: 'matchTransitions' }] as never,
    [{ name: 'auth-security-event' }] as never,
    {
      sweepEnabled: true,
      sweepIntervalMs: 60_000,
      disabledTasks: parseDisabledSweepTasks(disabled),
    },
  ).onApplicationBootstrap();
  return warn;
}

describe('parseDisabledSweepTasks', () => {
  it('쉼표로 나눈 이름의 앞뒤 공백과 빈 칸을 버린다', () => {
    expect([...parseDisabledSweepTasks(' matchTransitions, ,auth-security-event ,')]).toEqual([
      'matchTransitions',
      'auth-security-event',
    ]);
    expect(parseDisabledSweepTasks('').size).toBe(0);
  });
});

describe('DisabledSweepTasksReporter', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('끈 작업이 없으면 아무것도 남기지 않는다', () => {
    expect(report('')).not.toHaveBeenCalled();
  });

  it('두 sweep의 작업 가운데 꺼진 것을 알리고, 어느 작업과도 맞지 않는 이름을 따로 알린다', () => {
    const warn = report('auth-security-event,matchTransitions,auth-securty-event');

    expect(warn.mock.calls).toEqual([
      ['Sweep tasks turned off: auth-security-event, matchTransitions'],
      ['LIFECYCLE_SWEEP_DISABLED_TASKS names no sweep task: auth-securty-event'],
    ]);
  });
});
