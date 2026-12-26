import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { afterSkeleton, skeletonRest } from './skeletonRest';
import { useAfterSkeleton } from './useAfterSkeleton';

// jsdom runs no animation, so each skeleton names when its own started and the page's clock stands still.
const DELAY_MS = 300;

function addSkeleton(startTime: number | null) {
  const element = document.createElement('span');
  element.setAttribute('data-skeleton', '');
  element.getAnimations = () =>
    [{ startTime, effect: { getComputedTiming: () => ({ delay: DELAY_MS }) } }] as never;
  document.body.append(element);
  return element;
}

describe('skeletonRest', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Object.defineProperty(document, 'timeline', {
      configurable: true,
      value: { currentTime: 1000 },
    });
  });
  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    document.body.replaceChildren();
    Reflect.deleteProperty(document, 'timeline');
  });

  it.each([
    ['no skeleton is on the page', [], 0],
    ['the skeleton is not visible yet', [900], 0],
    ['the skeleton has just been seen', [650], 250],
    ['the skeleton was seen long enough', [100], 0],
    ['the animation has not started', [null], 0],
    ['two are on the page: the later one decides', [500, 680], 280],
  ])('answers how long to wait when %s', (_when, starts, rest) => {
    starts.forEach(addSkeleton);
    expect(skeletonRest()).toBe(rest);
  });

  it('draws a quick answer at once and holds one that would make the skeleton flash', () => {
    const draw = vi.fn();
    afterSkeleton(draw);
    expect(draw).toHaveBeenCalledTimes(1);

    addSkeleton(650);
    afterSkeleton(draw);
    expect(draw).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(250);
    expect(draw).toHaveBeenCalledTimes(2);

    afterSkeleton(draw)();
    vi.advanceTimersByTime(1000);
    expect(draw).toHaveBeenCalledTimes(2);
  });

  describe('in a browser that can fade a page', () => {
    const fades: (() => void)[] = [];
    beforeEach(() => {
      fades.length = 0;
      Object.assign(document, {
        // The browser calls back a frame later, and tells of a fade it did not show.
        startViewTransition: (change: () => void) => {
          fades.push(change);
          return { ready: Promise.reject(new Error('skipped')) };
        },
      });
    });
    afterEach(() => void Reflect.deleteProperty(document, 'startViewTransition'));

    it('draws a quick answer into its blank place at once, without a fade', () => {
      const draw = vi.fn();
      addSkeleton(900);
      afterSkeleton(draw);
      expect(fades).toEqual([]);
      expect(draw).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['seen long enough', 100, 0],
      ['just turning visible', 690, 290],
    ])('fades what was read into the place of a skeleton %s', (_when, start, rest) => {
      const draw = vi.fn();
      addSkeleton(start);
      afterSkeleton(draw);
      vi.advanceTimersByTime(rest);
      expect(fades).toHaveLength(1);
      expect(draw).not.toHaveBeenCalled();
      fades[0]!();
      expect(draw).toHaveBeenCalledTimes(1);
    });

    it('draws what has no blank place at once', () => {
      const draw = vi.fn();
      afterSkeleton(draw);
      expect(fades).toEqual([]);
      expect(draw).toHaveBeenCalledTimes(1);
    });

    it('draws nothing when it is called off before the browser calls back', () => {
      const draw = vi.fn();
      addSkeleton(100);
      afterSkeleton(draw)();
      fades[0]!();
      expect(draw).not.toHaveBeenCalled();
    });
  });

  it('holds what the session says while the skeleton in its place has just been seen', () => {
    const { result, rerender } = renderHook(({ told }) => useAfterSkeleton(told), {
      initialProps: { told: undefined as string | undefined },
    });
    addSkeleton(650);
    rerender({ told: 'SUSPENDED' });
    expect(result.current).toBeUndefined();
    act(() => vi.advanceTimersByTime(250));
    expect(result.current).toBe('SUSPENDED');
    // What it says later takes its place at once.
    rerender({ told: 'BANNED' });
    expect(result.current).toBe('BANNED');
  });

  it('draws what the session said before the page at once', () => {
    addSkeleton(650);
    expect(renderHook(() => useAfterSkeleton('SUSPENDED')).result.current).toBe('SUSPENDED');
  });
});
