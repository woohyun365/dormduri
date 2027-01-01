import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { usePicking, type Removal } from './usePicking';

const picking = (listed: string, answer: () => Promise<Removal> = async () => 'done') => {
  const remove = vi.fn<(ids: readonly string[]) => Promise<Removal>>(answer);
  const { result, rerender } = renderHook(({ rows }) => usePicking([...rows], remove), {
    initialProps: { rows: listed },
  });
  return {
    remove,
    now: () => result.current,
    picked: () => result.current.picked && [...result.current.picked].join(''),
    list: (rows: string) => rerender({ rows }),
    /** Calls one after the other, each on what the last one left. */
    does: async (...steps: ((at: ReturnType<typeof usePicking>) => void)[]) => {
      for (const step of steps) await act(async () => step(result.current));
    },
  };
};

describe('usePicking', () => {
  it('picks and unpicks a row, all of them and none', async () => {
    const { now, picked, does } = picking('abc');
    expect(picked()).toBeNull();
    await does((at) => at.onStart());
    expect(picked()).toBe('');
    await does(
      (at) => at.onPick('a'),
      (at) => at.onPick('b'),
      (at) => at.onPick('a'),
    );
    expect(picked()).toBe('b');
    expect(now().all).toBe(false);
    await does((at) => at.onPickAll());
    expect(picked()).toBe('abc');
    expect(now().all).toBe(true);
    await does((at) => at.onPickAll());
    expect(picked()).toBe('');
    await does((at) => at.onCancel());
    expect(picked()).toBeNull();
  });

  it('asks before it deletes, and ends the picking once it did', async () => {
    const { remove, now, picked, does } = picking('abc');
    await does(
      (at) => at.onStart(),
      (at) => at.onPick('c'),
      (at) => at.onPick('a'),
      (at) => at.onAsk(),
    );
    expect(now().state).toBe('asking');
    await does((at) => at.onKeep());
    expect(now().state).toBe('idle');
    expect(picked()).toBe('ac');
    expect(remove).not.toHaveBeenCalled();

    await does(
      (at) => at.onAsk(),
      (at) => at.onConfirm(),
    );
    expect(remove).toHaveBeenCalledExactlyOnceWith(['a', 'c']);
    expect(picked()).toBeNull();
    expect(now()).toMatchObject({ state: 'idle', removals: 1 });
  });

  it('deletes once however often it is confirmed', async () => {
    const answer = Promise.withResolvers<Removal>();
    const { remove, now, does } = picking('ab', () => answer.promise);
    await does(
      (at) => at.onStart(),
      (at) => at.onPickAll(),
      (at) => at.onAsk(),
      (at) => at.onConfirm(),
    );
    expect(now().state).toBe('running');
    await does((at) => at.onConfirm());
    expect(remove).toHaveBeenCalledOnce();
    await does(() => answer.resolve('done'));
    expect(now().state).toBe('idle');
  });

  it('keeps what could not be deleted picked, and says so until the next press', async () => {
    const { now, picked, list, does } = picking('abc', async () => 'unreached');
    await does(
      (at) => at.onStart(),
      (at) => at.onPickAll(),
      (at) => at.onAsk(),
      (at) => at.onConfirm(),
    );
    // The first part of them was deleted.
    list('bc');
    expect(now()).toMatchObject({ state: 'unreached', removals: 0 });
    expect(picked()).toBe('bc');
    await does((at) => at.onPick('b'));
    expect(now().state).toBe('idle');
  });

  it('leaves the question closed to the page the member goes to', async () => {
    const { now, does } = picking('a', async () => 'leaving');
    await does(
      (at) => at.onStart(),
      (at) => at.onPick('a'),
      (at) => at.onAsk(),
      (at) => at.onConfirm(),
    );
    expect(now()).toMatchObject({ state: 'running', removals: 0 });
  });

  it('drops a row that left the list, and ends with the last of them', async () => {
    const { remove, picked, list, does } = picking('abc');
    await does(
      (at) => at.onStart(),
      (at) => at.onPick('a'),
      (at) => at.onAsk(),
    );
    list('bcd');
    expect(picked()).toBe('');
    await does((at) => at.onConfirm());
    expect(remove).not.toHaveBeenCalled();
    list('');
    expect(picked()).toBeNull();
    list('e');
    expect(picked()).toBeNull();
  });
});
