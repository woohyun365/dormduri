import { describe, expect, it } from 'vitest';
import { campusMetaSchema } from '@repo/shared/campus';
import { campusSchema, genderSchema } from '@repo/profile-contract';

describe('identity reference contract', () => {
  it('profile contract의 campus/gender primitive와 공유 package의 campus metadata schema를 제공한다', () => {
    expect(campusSchema.parse('CHUNCHEON')).toBe('CHUNCHEON');
    expect(campusSchema.safeParse('WONJU').success).toBe(false);
    expect(genderSchema.parse('M')).toBe('M');
    expect(genderSchema.safeParse('UNKNOWN').success).toBe(false);

    expect(
      campusMetaSchema.parse({
        code: 'CHUNCHEON',
        nameKo: '춘천캠퍼스',
        isOperated: true,
      }),
    ).toEqual({ code: 'CHUNCHEON', nameKo: '춘천캠퍼스', isOperated: true });
  });
});
