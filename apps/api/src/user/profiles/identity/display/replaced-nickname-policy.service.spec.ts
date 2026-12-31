import { describe, expect, it, vi } from 'vitest';
import { NicknameMeasureRegistry } from '../../ports/nickname-measure.port.js';
import { DisplayIdentityNicknamePolicyError } from './display-identity-nickname-policy.service.js';
import { ReplacedNicknamePolicy } from './replaced-nickname-policy.service.js';

const NICKNAME = { normalized: '바뀐닉네임' };

function createPolicy(input: { measureIds: string[]; standing: boolean }) {
  const isAnyStanding = vi.fn().mockResolvedValue(input.standing);
  const measures = new NicknameMeasureRegistry();
  measures.register({ isAnyStanding });
  const findMany = vi
    .fn()
    .mockResolvedValue(input.measureIds.map((contentMeasureId) => ({ contentMeasureId })));
  const client = { userDisplayIdentityNicknameChangeEvent: { findMany } } as never;
  return { client, findMany, isAnyStanding, policy: new ReplacedNicknamePolicy(measures) };
}

describe('ReplacedNicknamePolicy', () => {
  it('운영자가 바꾼 적이 없는 닉네임은 조치를 묻지 않고 받는다', async () => {
    const { client, findMany, isAnyStanding, policy } = createPolicy({
      measureIds: [],
      standing: true,
    });

    await expect(policy.assertNotReplaced(client, 'user-1', NICKNAME)).resolves.toBeUndefined();

    expect(findMany).toHaveBeenCalledExactlyOnceWith({
      where: {
        userId: 'user-1',
        previousNicknameNormalized: '바뀐닉네임',
        contentMeasureId: { not: null },
      },
      select: { contentMeasureId: true },
    });
    expect(isAnyStanding).not.toHaveBeenCalled();
  });

  it('바꾼 조치가 남아 있으면 금칙어와 같은 이유와 문구로 거절한다', async () => {
    const { client, isAnyStanding, policy } = createPolicy({
      measureIds: ['measure-1', 'measure-2'],
      standing: true,
    });

    await expect(policy.assertNotReplaced(client, 'user-1', NICKNAME)).rejects.toEqual(
      new DisplayIdentityNicknamePolicyError(
        'MODERATION_REJECTED',
        '닉네임에 사용할 수 없는 단어가 포함되어 있어요.',
      ),
    );
    expect(isAnyStanding).toHaveBeenCalledExactlyOnceWith(client, ['measure-1', 'measure-2']);
  });

  it('바꾼 조치가 모두 취소됐으면 받는다', async () => {
    const { client, policy } = createPolicy({ measureIds: ['measure-1'], standing: false });

    await expect(policy.assertNotReplaced(client, 'user-1', NICKNAME)).resolves.toBeUndefined();
  });
});
