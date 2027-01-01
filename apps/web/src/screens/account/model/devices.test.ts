import { AUTH_UNKNOWN_DEVICE_NAME, type AuthSessionDevice } from '@repo/account-contract';
import { describe, expect, it } from 'vitest';
import { formatLastUsed, orderDevices, shapeOfDevice } from './devices';

const device = (id: string, lastUsedAt: string, current = false): AuthSessionDevice => ({
  id,
  clientKind: 'WEB',
  deviceName: 'Chrome · macOS',
  createdAt: '2026-01-01T00:00:00+09:00',
  lastUsedAt,
  current,
});

describe('device list', () => {
  it('puts this device first and the others by their latest use', () => {
    const ordered = orderDevices([
      device('old', '2026-12-01T09:00:00+09:00'),
      device('this', '2026-11-01T09:00:00+09:00', true),
      device('new', '2026-12-09T09:00:00+09:00'),
    ]);
    expect(ordered.map(({ id }) => id)).toEqual(['this', 'new', 'old']);
  });

  it.each([
    ['WEB', 'Safari · iOS', 'phone'],
    ['WEB', 'Samsung Internet · Android', 'phone'],
    ['WEB', 'Android', 'phone'],
    ['MOBILE', AUTH_UNKNOWN_DEVICE_NAME, 'phone'],
    ['WEB', 'Safari · iPadOS', 'tablet'],
    ['MOBILE', 'iPadOS', 'tablet'],
    ['WEB', 'Chrome · macOS', 'computer'],
    ['WEB', 'Edge · Windows', 'computer'],
    ['WEB', 'Chrome', 'computer'],
    ['WEB', AUTH_UNKNOWN_DEVICE_NAME, 'computer'],
  ] as const)(
    'draws the device of a %s login named %s as a %s',
    (clientKind, deviceName, shape) => {
      expect(shapeOfDevice({ clientKind, deviceName })).toBe(shape);
    },
  );

  it('reads the last use in Korean time, with the year only when it is not this year', () => {
    const now = new Date('2026-12-10T03:00:00Z');
    // 06:02 UTC is 15:02 in Seoul.
    expect(formatLastUsed('2026-12-09T06:02:00Z', now)).toBe('12월 9일 오후 3:02');
    // 15:30 UTC on the 31st is already the next day, and the next year, in Seoul.
    expect(formatLastUsed('2025-12-31T15:30:00Z', now)).toBe('1월 1일 오전 12:30');
    expect(formatLastUsed('2025-12-02T00:15:00Z', now)).toBe('2025년 12월 2일 오전 9:15');
  });
});
