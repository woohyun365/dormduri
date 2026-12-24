import { describe, expect, it } from 'vitest';
import { moderationTermListQuerySchema } from '@repo/shared/backoffice';
import { readTermAddress, TERM_TEXT_INPUT, termListHref } from './term-address';

describe('the address of 금칙어 사전', () => {
  it('reads what its own links write', () => {
    const address = {
      text: '예시말',
      category: 'BLOCKED_TEXT',
      surface: 'NICKNAME',
      source: 'OPERATIONS',
      active: 'false',
    } as const;
    const { searchParams } = new URL(termListHref(address), 'http://console.test');
    expect(readTermAddress(Object.fromEntries(searchParams))).toEqual(address);
  });

  // The API refuses a filter it does not know, which would open the error screen instead of the list.
  it.each<Record<string, string>>([
    { text: '!!' },
    { text: ' ♥ ' },
    { text: '가'.repeat(101) },
    { category: 'OTHER' },
    { surface: 'OTHER' },
    { source: 'OTHER' },
    { active: 'yes' },
  ])('leaves out a filter the API refuses: %j', (query) => {
    expect(moderationTermListQuerySchema.safeParse(query).success).toBe(false);
    const read = readTermAddress(query);
    expect(Object.values(read).every((value) => value === undefined)).toBe(true);
  });

  it('has the fields take the words the API takes', () => {
    const field = new RegExp(`^(?:${TERM_TEXT_INPUT.pattern})$`, 'v');
    for (const text of ['예시말', 'abc', '7', '!예!', '!!', '♥', ' ', '-_-']) {
      expect([text, field.test(text)]).toEqual([
        text,
        moderationTermListQuerySchema.safeParse({ text }).success,
      ]);
    }
  });
});
