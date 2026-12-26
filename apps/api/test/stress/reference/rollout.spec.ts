import { describe, expect, it } from 'vitest';

import { performRollout, prepareApi, startWithOneApi } from './rollout.mjs';
import { STAGES } from './stages.js';

const START = Date.parse('2026-12-25T03:00:00Z');
const seconds = (iso: string | undefined) => (Date.parse(iso ?? '') - START) / 1_000;

/** 명령마다 정한 시간이 걸리는 참조 host. */
function host(cost: Readonly<Record<string, number>> = {}, failing?: string) {
  let time = START;
  const calls: [string, number][] = [];
  return {
    calls,
    now: () => time,
    pause: (ms: number) => {
      time += Math.max(0, ms);
      return Promise.resolve();
    },
    command: (name: string) => {
      calls.push([name, (time - START) / 1_000]);
      if (name === failing) return Promise.reject(new Error(`${name} failed`));
      time += (cost[name] ?? 0) * 1_000;
      return Promise.resolve('');
    },
    beforeHandOver: () => {
      calls.push(['compare-mail', (time - START) / 1_000]);
      return Promise.resolve();
    },
  };
}
const run = (stage: string, target: ReturnType<typeof host>) => {
  const times = {};
  return {
    times: times as Record<string, string>,
    done: performRollout({
      plan: STAGES[stage]!.rollout!,
      startedAt: START,
      times,
      ...target,
    }),
  };
};

describe('API를 바꾸는 차례', () => {
  it('운영 배포처럼 띄우고, 확인하고, 옛 API가 지표를 멈추기 전에 메일 수를 맞춘 뒤 작업을 넘긴다', async () => {
    const target = host();
    await prepareApi(target.command, target.beforeHandOver);
    expect(target.calls.map(([name]) => name)).toEqual([
      'api-beside',
      'api-check',
      'compare-mail',
      'api-hand-over',
    ]);
  });

  it('two-apis는 2분 뒤 준비하고, 바꾼 뒤 5분을 함께 둔 다음 옛 API를 멈춘다', async () => {
    const target = host({ 'api-beside': 40, 'api-hand-over': 20, 'api-switch': 5 });
    const { times, done } = run('two-apis', target);
    await done;
    expect(target.calls).toEqual([
      ['api-beside', 120],
      ['api-check', 160],
      ['compare-mail', 160],
      ['api-hand-over', 160],
      ['api-switch', 180],
      ['api-stop-old', 485],
    ]);
    expect(
      [times.switchStartedAt, times.switchedAt, times.stopStartedAt, times.stoppedAt].map(seconds),
    ).toEqual([180, 185, 485, 485]);
  });

  it('reconnect-60은 준비한 API로 3분 30초에 바꾸고 35초 뒤 옛 API를 멈춘다', async () => {
    const target = host();
    await run('reconnect-60', target).done;
    expect(target.calls).toEqual([
      ['api-switch', 210],
      ['api-stop-old', 245],
    ]);
  });

  it.each([
    [119, true],
    [121, false],
  ])('5분까지 바꾸지 못하면 둘을 함께 둔 값을 재지 않는다(준비 %d초)', async (beside, kept) => {
    const target = host({ 'api-beside': beside, 'api-switch': 60 });
    const { times, done } = run('two-apis', target);
    if (kept) await done;
    else await expect(done).rejects.toThrow('5분까지 보낼 곳을 바꾸지 못함');
    expect(target.calls.some(([name]) => name === 'api-stop-old')).toBe(kept);
    expect(times.stopStartedAt === undefined).toBe(!kept);
  });

  it.each(['api-beside', 'api-check', 'api-hand-over', 'api-switch'])(
    '%s에서 실패하면 옛 API를 멈추지 않고 끝난다',
    async (failing) => {
      const target = host({}, failing);
      await expect(run('two-apis', target).done).rejects.toThrow(`${failing} failed`);
      expect(target.calls.at(-1)![0]).toBe(failing);
    },
  );

  it.each(['api-single', 'api-beside', 'api-stop-old'])(
    '%s에서 실패해도 API 하나로 되돌리는 일이 남는다',
    async (failing) => {
      const target = host({}, failing);
      const undo: (() => Promise<unknown>)[] = [];
      await expect(
        startWithOneApi(target.command, undo).then(() => run('two-apis', target).done),
      ).rejects.toThrow(`${failing} failed`);
      expect(target.calls[0]![0]).toBe('api-single');
      target.calls.length = 0;
      await Promise.allSettled(undo.map((step) => step()));
      expect(target.calls.map(([name]) => name)).toEqual(['api-single']);
    },
  );
});
