import { describe, expect, it } from 'vitest';
import { pageCursorOf } from './page-query';

const CURSOR = {
  beforeTime: '2026-12-22T22:14:35.000Z',
  beforeId: 'd1000004-0000-4000-8000-00000000e404',
};

describe('pageCursorOf', () => {
  it('takes the cursor out of the other parameters of the address', () => {
    expect(pageCursorOf({ ...CURSOR, days: '7', type: 'LOGIN_FAILURE' })).toEqual(CURSOR);
  });

  it('opens the first page for no cursor, half of one or one the screens did not write', () => {
    expect(pageCursorOf({})).toEqual({});
    expect(pageCursorOf({ beforeTime: CURSOR.beforeTime })).toEqual({});
    expect(pageCursorOf({ beforeId: CURSOR.beforeId })).toEqual({});
    expect(pageCursorOf({ ...CURSOR, beforeId: 'x' })).toEqual({});
  });
});
