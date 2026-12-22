import { globalNoticeCursorSchema } from '@repo/shared/notices';
import { describe, expect, it } from 'vitest';
import { decodeNoticeCursor, encodeNoticeCursor } from './notice-cursor.js';

const ROW = {
  createdAt: new Date('2026-12-22T03:00:00.123Z'),
  id: '0f8fad5b-d9cb-469f-a165-70867728950e',
};
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

describe('notice list cursor', () => {
  it('returns the row it was written from and fits the contract', () => {
    const cursor = encodeNoticeCursor(ROW);
    expect(globalNoticeCursorSchema.parse(cursor)).toBe(cursor);
    expect(decodeNoticeCursor(cursor)).toEqual(ROW);
  });

  it.each([
    ['text that is no cursor', 'not-a-cursor'],
    ['a value that is no object', encode('2026-12-22T03:00:00.123Z')],
    ['a missing id', encode({ createdAt: '2026-12-22T03:00:00.123Z' })],
    ['a time that is no time', encode({ createdAt: 'yesterday', id: ROW.id })],
    ['a field it does not know', encode({ createdAt: '2026-12-22T03:00:00Z', id: ROW.id, x: 1 })],
  ])('refuses %s as an invalid request', (_name, cursor) => {
    expect(() => decodeNoticeCursor(cursor)).toThrow(
      expect.objectContaining({ code: 'invalid_request' }),
    );
  });
});
