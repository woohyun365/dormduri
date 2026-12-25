import { describe, expect, it } from 'vitest';
import { introForOthers, matchRequestNoteForOthers } from '../src/index.js';

const hiddenAt = new Date('2027-03-02T00:00:00.000Z');

describe('hidden content', () => {
  it('숨기지 않은 소개와 메모는 원문 그대로 준다', () => {
    expect(introForOthers({ intro: '조용한 편이에요', introHiddenAt: null })).toBe(
      '조용한 편이에요',
    );
    expect(introForOthers({ intro: '', introHiddenAt: null })).toBe('');
    expect(matchRequestNoteForOthers({ note: '같이 지내요', noteHiddenAt: null })).toBe(
      '같이 지내요',
    );
    expect(matchRequestNoteForOthers({ note: null, noteHiddenAt: null })).toBeNull();
  });

  it('숨긴 소개와 메모는 원문 대신 운영 정책에 따라 가렸다는 문구를 준다', () => {
    expect(introForOthers({ intro: '숨긴 원문', introHiddenAt: hiddenAt })).toBe(
      '운영 정책에 따라 가린 소개입니다.',
    );
    expect(matchRequestNoteForOthers({ note: '숨긴 원문', noteHiddenAt: hiddenAt })).toBe(
      '운영 정책에 따라 가린 메시지입니다.',
    );
  });
});
