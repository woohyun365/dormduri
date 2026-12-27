import { afterEach, describe, expect, it, vi } from 'vitest';
import { beginPageCheck, pageChecked } from './page-check';

describe('the check of the page', () => {
  afterEach(() => vi.restoreAllMocks());

  // Next's browsers start at Safari 16.4 and Chrome 111, and Promise.withResolvers came later (17.4 and 119).
  it('runs in a browser without Promise.withResolvers, and lets a call go out once it answered', async () => {
    vi.spyOn(Promise, 'withResolvers').mockImplementation(() => {
      throw new TypeError('Promise.withResolvers is not a function');
    });
    expect(pageChecked()).toBe(true);
    const answered = beginPageCheck();
    const goes = vi.fn();
    const call = Promise.resolve(pageChecked()).then(goes);
    await Promise.resolve();
    expect(goes).not.toHaveBeenCalled();
    answered();
    await call;
    expect(goes).toHaveBeenCalledWith(true);
    expect(pageChecked()).toBe(true);
  });
});
