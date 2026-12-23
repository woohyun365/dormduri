import { describe, expect, it } from 'vitest';
import {
  findNicknameTerms,
  getNicknamePolicyError,
  getPublicTextError,
  type ModerationTermsByCategory,
} from '../src/index.js';

describe('nickname policy', () => {
  it('닉네임 금지어를 DB source-of-truth로 차단한다', () => {
    const terms: ModerationTermsByCategory = {
      blocked: [
        {
          normalizedTerm: '섹스',
          matchMode: 'INCLUDES',
          term: '섹스',
        },
      ],
      reserved: [],
    };

    expect(getNicknamePolicyError('섹스장인', terms)).toBe(
      '닉네임에 사용할 수 없는 단어가 포함되어 있어요.',
    );
  });

  it('영문 예약어는 exact match만 차단한다', () => {
    const terms: ModerationTermsByCategory = {
      blocked: [],
      reserved: [
        {
          normalizedTerm: 'test',
          matchMode: 'EXACT',
          term: 'test',
        },
      ],
    };

    expect(getNicknamePolicyError('greatest', terms)).toBeNull();
  });

  it('탈퇴/비식별/예외 표시용 reserved nickname은 사용자 닉네임으로 차단한다', () => {
    const terms: ModerationTermsByCategory = {
      blocked: [],
      reserved: [
        {
          normalizedTerm: '탈퇴한사용자',
          matchMode: 'INCLUDES',
          term: '탈퇴한사용자',
        },
        {
          normalizedTerm: '프로필확인불가',
          matchMode: 'INCLUDES',
          term: '프로필확인불가',
        },
      ],
    };

    expect(getNicknamePolicyError('탈퇴한 사용자', terms)).toBe(
      '닉네임에 사용할 수 없는 단어가 포함되어 있어요.',
    );
    expect(getNicknamePolicyError('프로필-확인_불가', terms)).toBe(
      '닉네임에 사용할 수 없는 단어가 포함되어 있어요.',
    );
  });

  it('영문 PREFIX term은 접두 변형만 차단해 정상 단어 false positive를 줄인다', () => {
    const terms: ModerationTermsByCategory = {
      blocked: [
        {
          normalizedTerm: 'sex',
          matchMode: 'PREFIX',
          term: 'sex',
        },
      ],
      reserved: [],
    };

    expect(getNicknamePolicyError('sex123', terms)).toBe(
      '닉네임에 사용할 수 없는 단어가 포함되어 있어요.',
    );
    expect(getNicknamePolicyError('sussex', terms)).toBeNull();
    expect(getNicknamePolicyError('niceguy', terms)).toBeNull();
  });

  it('예약어 예외 호출은 예약어만 건너뛰고 금지어는 그대로 차단한다', () => {
    const terms: ModerationTermsByCategory = {
      blocked: [{ normalizedTerm: '섹스', matchMode: 'INCLUDES', term: '섹스' }],
      reserved: [{ normalizedTerm: '운영자', matchMode: 'INCLUDES', term: '운영자' }],
    };

    expect(getNicknamePolicyError('운영자점검1', terms)).toBe(
      '닉네임에 사용할 수 없는 단어가 포함되어 있어요.',
    );
    expect(getNicknamePolicyError('운영자점검1', terms, { allowReservedTerms: true })).toBeNull();
    expect(getNicknamePolicyError('운영자섹스', terms, { allowReservedTerms: true })).toBe(
      '닉네임에 사용할 수 없는 단어가 포함되어 있어요.',
    );
  });

  it('빈 닉네임은 입력하라는 문구다', () => {
    expect(getNicknamePolicyError('  ', { blocked: [], reserved: [] })).toBe(
      '닉네임을 입력해주세요.',
    );
  });

  it('걸린 사전 항목은 문구 판정과 같은 규칙으로 고른다', () => {
    const terms = {
      blocked: [
        { id: 'b1', term: '시발', normalizedTerm: '시발', matchMode: 'INCLUDES' as const },
        { id: 'b2', term: 'sex', normalizedTerm: 'sex', matchMode: 'PREFIX' as const },
      ],
      reserved: [
        { id: 'r1', term: '운영자', normalizedTerm: '운영자', matchMode: 'INCLUDES' as const },
      ],
    };
    const ids = (nickname: string, options = {}) =>
      findNicknameTerms(nickname, terms, options).map((term) => term.id);

    expect(ids('운영자 시1발')).toEqual(['r1', 'b1']);
    expect(ids('운영자 시1발', { allowReservedTerms: true })).toEqual(['b1']);
    expect(ids('sussex')).toEqual([]);
    for (const nickname of ['운영자 시1발', 'sex123', 'sussex', '하늘2026']) {
      expect([nickname, ids(nickname).length > 0]).toEqual([
        nickname,
        getNicknamePolicyError(nickname, terms) !== null,
      ]);
    }
  });
});

describe('public text', () => {
  const terms: ModerationTermsByCategory = {
    blocked: [{ term: '금지어', normalizedTerm: '금지어', matchMode: 'INCLUDES' }],
    reserved: [{ term: '운영자', normalizedTerm: '운영자', matchMode: 'INCLUDES' }],
  };

  it('자리마다 문구가 다르고 예약어는 보지 않는다', () => {
    expect(getPublicTextError('금지어 포함', 'intro', terms)).toBe(
      '자기소개에 사용할 수 없는 표현이 포함되어 있습니다.',
    );
    expect(getPublicTextError('금 지 어', 'matchRequestNote', terms)).toBe(
      '매칭 신청 메시지에 사용할 수 없는 표현이 포함되어 있습니다.',
    );
    expect(getPublicTextError('운영자님 안녕하세요', 'intro', terms)).toBeNull();
    expect(getPublicTextError('   ', 'intro', terms)).toBeNull();
  });
});
