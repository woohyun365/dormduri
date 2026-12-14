import { describe, expect, it } from 'vitest';
import { validatePasswordConfirm } from './passwordConfirm';

describe('validatePasswordConfirm', () => {
  it('일치 -> 빈 문자열', () => {
    expect(validatePasswordConfirm('abcd1234', 'abcd1234')).toBe('');
  });

  it('불일치 -> 에러', () => {
    expect(validatePasswordConfirm('abcd1234', 'abcd5678')).toBeTruthy();
  });

  it('빈 문자열끼리 일치 -> 빈 문자열', () => {
    expect(validatePasswordConfirm('', '')).toBe('');
  });

  it('시각적으로 비슷해도 다른 code point는 일치로 처리하지 않는다', () => {
    expect(validatePasswordConfirm('Password2026', 'Ｐassword2026')).toBeTruthy();
  });
});
