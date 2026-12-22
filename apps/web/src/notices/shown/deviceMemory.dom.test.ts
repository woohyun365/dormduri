import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  closedOnDevice,
  closeOnDevice,
  keepClosedOnDevice,
  setAsideForToday,
  setAsideToday,
} from './deviceMemory';

// 23:59 and 00:01 of the next day in Korea.
const lateEvening = new Date('2026-12-22T14:59:00.000Z');
const afterMidnight = new Date('2026-12-22T15:01:00.000Z');

describe('what the device remembers of the notices', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it('keeps the window closed until the Korean day ends, adding the notices closed on the same day', () => {
    setAsideForToday(['a', 'b'], lateEvening);
    setAsideForToday(['b', 'c'], lateEvening);
    expect([...setAsideToday(lateEvening)]).toEqual(['a', 'b', 'c']);
    expect([...setAsideToday(afterMidnight)]).toEqual([]);

    setAsideForToday(['d'], afterMidnight);
    expect([...setAsideToday(afterMidnight)]).toEqual(['d']);
  });

  it('keeps the bands a visitor closed, and drops those no longer shown', () => {
    closeOnDevice('a');
    closeOnDevice('b');
    closeOnDevice('a');
    expect([...closedOnDevice()]).toEqual(['a', 'b']);
    keepClosedOnDevice(new Set(['b', 'c']));
    expect([...closedOnDevice()]).toEqual(['b']);
  });

  it.each(['{', '1', '{"day":1,"ids":["a"]}', '{"day":"2026-12-22","ids":[1]}', '["a",1]', 'null'])(
    'reads %s, which is not its own shape, as nothing',
    (stored) => {
      closeOnDevice('a');
      setAsideForToday(['a'], lateEvening);
      for (const key of Object.keys(localStorage)) localStorage.setItem(key, stored);
      expect(closedOnDevice().size).toBe(0);
      expect(setAsideToday(lateEvening).size).toBe(0);
    },
  );

  it('forgets, without an error, on a device that keeps nothing', () => {
    const refuse = () => {
      throw new DOMException('denied', 'SecurityError');
    };
    vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse });
    closeOnDevice('a');
    setAsideForToday(['a'], lateEvening);
    keepClosedOnDevice(new Set());
    expect(closedOnDevice().size).toBe(0);
    expect(setAsideToday(lateEvening).size).toBe(0);
  });
});
