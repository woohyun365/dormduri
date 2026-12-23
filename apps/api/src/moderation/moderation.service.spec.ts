import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ModerationService } from './moderation.service.js';

describe('ModerationService', () => {
  const repository = {
    findActiveTerms: vi.fn(),
  };

  let service: ModerationService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new ModerationService(repository as never);
  });

  it('동일 surface는 TTL cache를 재사용해 repository 조회를 반복하지 않는다', async () => {
    repository.findActiveTerms.mockResolvedValue({
      blocked: [
        {
          normalizedTerm: '금지어',
          matchMode: 'INCLUDES',
          term: '금지어',
        },
      ],
      reserved: [],
    });

    await expect(service.moderatePublicText('금지어 포함', 'intro')).resolves.toEqual({
      ok: false,
      error: '자기소개에 사용할 수 없는 표현이 포함되어 있습니다.',
    });
    await expect(service.moderatePublicText('금지어 포함', 'intro')).resolves.toEqual({
      ok: false,
      error: '자기소개에 사용할 수 없는 표현이 포함되어 있습니다.',
    });

    expect(repository.findActiveTerms).toHaveBeenCalledTimes(1);
    expect(repository.findActiveTerms).toHaveBeenCalledWith('intro');
  });

  it('닉네임은 nickname 사전으로 판정하고 예약어 예외 option을 그대로 넘긴다', async () => {
    repository.findActiveTerms.mockResolvedValue({
      blocked: [{ normalizedTerm: '섹스', matchMode: 'INCLUDES', term: '섹스' }],
      reserved: [{ normalizedTerm: '운영자', matchMode: 'INCLUDES', term: '운영자' }],
    });

    await expect(service.validateNicknamePolicy('운영자점검1')).resolves.toBe(
      '닉네임에 사용할 수 없는 단어가 포함되어 있어요.',
    );
    await expect(
      service.validateNicknamePolicy('운영자점검1', { allowReservedTerms: true }),
    ).resolves.toBeNull();
    expect(repository.findActiveTerms).toHaveBeenCalledTimes(1);
    expect(repository.findActiveTerms).toHaveBeenCalledWith('nickname');
  });
});
