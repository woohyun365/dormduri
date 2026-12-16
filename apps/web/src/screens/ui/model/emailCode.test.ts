import { describe, expect, it } from 'vitest';
import { normalizeEmailCode } from './emailCode';

describe('normalizeEmailCode', () => {
  it('keeps the six digits of a code pasted with spaces or words', () => {
    expect(normalizeEmailCode(' 123 456 ')).toBe('123456');
    expect(normalizeEmailCode('인증 코드: 123-4567')).toBe('123456');
  });
});
