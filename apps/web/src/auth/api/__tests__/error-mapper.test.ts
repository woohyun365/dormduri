import { describe, expect, it } from 'vitest';
import { mapAuthRequestError, mapLoginError } from '../error-mapper';

describe('the words of a refused request', () => {
  const written = {
    success: false,
    code: 'A_CODE_TO_COME',
    error: '서버 문장',
    message: '서버 글',
  };

  it.each([
    ['a request', mapAuthRequestError],
    ['a login', mapLoginError],
  ])('are one sentence of the client for %s with an unknown code', (_name, map) => {
    expect(map(400, written)).toBe('요청 처리에 실패했어요.');
    expect(map(409, { success: false })).toBe('요청 처리에 실패했어요.');
  });
});
