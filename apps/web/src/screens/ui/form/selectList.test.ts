import { describe, expect, it } from 'vitest';
import { LIST_MAX_HEIGHT, listKeyMove, placeList } from './selectList';

describe('placeList', () => {
  it('opens under the field while the list fits there, no taller than its limit', () => {
    expect(
      placeList({ fieldTop: 100, fieldBottom: 148, viewportHeight: 900, contentHeight: 600 }),
    ).toEqual({ above: false, maxHeight: LIST_MAX_HEIGHT });
  });

  it('opens above when the list does not fit under the field and there is more room above', () => {
    expect(
      placeList({ fieldTop: 600, fieldBottom: 648, viewportHeight: 768, contentHeight: 600 }),
    ).toEqual({ above: true, maxHeight: LIST_MAX_HEIGHT });
  });

  it('is cut to the room of the larger side of a low window', () => {
    const place = placeList({
      fieldTop: 100,
      fieldBottom: 148,
      viewportHeight: 390,
      contentHeight: 600,
    });
    expect(place.above).toBe(false);
    expect(place.maxHeight).toBeLessThan(LIST_MAX_HEIGHT);
    expect(148 + place.maxHeight).toBeLessThan(390);
  });

  it('counts no room under the bar that stays on top of the page', () => {
    const low = { fieldTop: 222, fieldBottom: 280, viewportHeight: 500, contentHeight: 600 };
    expect(placeList(low).above).toBe(true);
    expect(placeList({ ...low, coveredTop: 64 }).above).toBe(false);
    const lower = { ...low, fieldTop: 282, fieldBottom: 340, coveredTop: 64 };
    expect(placeList(lower)).toEqual({ above: true, maxHeight: 282 - 64 - 8 });
  });

  it('never has a negative height for a field scrolled out of the window', () => {
    expect(
      placeList({ fieldTop: -90, fieldBottom: -42, viewportHeight: 20, contentHeight: 600 })
        .maxHeight,
    ).toBeGreaterThanOrEqual(0);
    expect(
      placeList({ fieldTop: 4, fieldBottom: 52, viewportHeight: 40, contentHeight: 600 }).maxHeight,
    ).toBe(0);
  });
});

describe('listKeyMove', () => {
  it('moves one choice at a time and stops at the ends', () => {
    expect(listKeyMove('ArrowDown', 1, 3)).toBe(2);
    expect(listKeyMove('ArrowDown', 2, 3)).toBe(2);
    expect(listKeyMove('ArrowUp', 1, 3)).toBe(0);
    expect(listKeyMove('ArrowUp', 0, 3)).toBe(0);
  });

  it('jumps with Home and End and leaves other keys alone', () => {
    expect(listKeyMove('Home', 2, 3)).toBe(0);
    expect(listKeyMove('End', 0, 3)).toBe(2);
    expect(listKeyMove('a', 0, 3)).toBeNull();
  });
});
