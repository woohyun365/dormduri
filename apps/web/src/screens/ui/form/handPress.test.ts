import { afterEach, describe, expect, it, vi } from 'vitest';
import { isHandPress } from './handPress';

const finger = { pointerType: 'touch', width: 24, height: 24, pressure: 1 };
const mouse = { pointerType: 'mouse', width: 1, height: 1, pressure: 0.5 };

describe('isHandPress', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['a mouse', mouse, { detail: 1, pointerType: 'mouse', mozInputSource: 1 }],
    ['a second press', mouse, { detail: 2, pointerType: 'mouse' }],
    ['a finger', finger, { detail: 1, pointerType: 'touch' }],
    ['a mouse in Safari, which tells no pressure', { ...mouse, pressure: 0 }, { detail: 1 }],
    ['a browser that tells the click alone', null, { detail: 1 }],
  ])('is %s', (_, down, click) => {
    expect(isHandPress(down, click)).toBe(true);
  });

  it.each([
    ['the keyboard, or a screen reader in Chrome', null, { detail: 0, pointerType: '' }],
    ['a screen reader in Firefox', null, { detail: 1, mozInputSource: 0 }],
    ['a click of no pointer', null, { detail: 1, pointerType: '' }],
    [
      'a double tap that has no size',
      { pointerType: 'mouse', width: 0, height: 0, pressure: 0 },
      { detail: 1, pointerType: 'mouse' },
    ],
  ])('is not %s', (_, down, click) => {
    expect(isHandPress(down, click)).toBe(false);
  });

  it('is not a double tap of TalkBack, a mouse of one point that presses nothing', () => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 16) Chrome/150' });
    const click = { detail: 1, pointerType: 'mouse' };
    expect(isHandPress({ ...mouse, pressure: 0 }, click)).toBe(false);
    expect(isHandPress(mouse, click)).toBe(true);
    expect(isHandPress(finger, { ...click, pointerType: 'touch' })).toBe(true);
  });
});
