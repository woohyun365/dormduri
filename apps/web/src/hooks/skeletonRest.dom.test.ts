import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { afterSkeleton, skeletonRest } from './skeletonRest';

// jsdom runs no animation, so each skeleton names when its own started and the page's clock stands still.
const DELAY_MS = 300;

function addSkeleton(startTime: number | null) {
  const element = document.createElement('span');
  element.setAttribute('data-skeleton', '');
  element.getAnimations = () =>
    [{ startTime, effect: { getComputedTiming: () => ({ delay: DELAY_MS }) } }] as never;
  document.body.append(element);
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
  });
});
