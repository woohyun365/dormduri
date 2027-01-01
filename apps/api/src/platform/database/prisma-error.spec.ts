import { Prisma } from '@repo/database/client';
import { describe, expect, it } from 'vitest';
import { isPrismaKnownRequestError, isUniqueConstraintError } from './prisma-error.js';

const knownError = (code: string) =>
  new Prisma.PrismaClientKnownRequestError('failed', { code, clientVersion: 'test' });

describe('isUniqueConstraintError', () => {
  it('Prisma client의 P2002만 유일 제약 오류로 본다', () => {
    expect(isUniqueConstraintError(knownError('P2002'))).toBe(true);
    expect(isUniqueConstraintError(knownError('P2003'))).toBe(false);
  });

  it('모양이나 문구만 같은 오류는 받지 않는다(isPrismaKnownRequestError는 받는다)', () => {
    for (const error of [{ code: 'P2002' }, new Error('Unique constraint failed on the fields')]) {
      expect(isUniqueConstraintError(error)).toBe(false);
      expect(isPrismaKnownRequestError(error, 'P2002')).toBe(true);
    }
    expect(isUniqueConstraintError(null)).toBe(false);
  });
});
