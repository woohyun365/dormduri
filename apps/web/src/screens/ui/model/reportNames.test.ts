import { describe, expect, it } from 'vitest';
import { reportedMember, reportTitle } from './reportNames';

const of = (targetType: string, targetNickname: string | null, targetWithdrawn = false) => ({
  targetType,
  targetNickname,
  targetWithdrawn,
});

describe('whom a report is about', () => {
  it('puts 님 after a nickname once, and after no other word', () => {
    expect(reportedMember(of('PROFILE', '푸른고래'))).toBe('푸른고래님');
    expect(reportedMember(of('PROFILE', '우리님'))).toBe('우리님');
    expect(reportedMember(of('PROFILE', null, true))).toBe('탈퇴한 사용자');
  });

  it.each([
    ['PROFILE', '신고한 사용자'],
    ['MATCH_REQUEST', '매칭 요청 상대'],
    ['CHAT_THREAD', '대화 상대'],
    ['CHAT_MESSAGE', '채팅 메시지 상대'],
    ['SUPPORT_TICKET', '문의 대상'],
    ['NEW_KIND', '신고한 사용자'],
  ])('has a word for a member whose nickname was not kept (%s)', (kind, word) => {
    expect(reportedMember(of(kind, null))).toBe(word);
  });

  it('names a report by its kind, and by the member alone for a kind this build does not know', () => {
    expect(reportTitle(of('MATCH_REQUEST', '푸른고래'))).toBe('매칭 요청 · 푸른고래님 신고');
    expect(reportTitle(of('NEW_KIND', '푸른고래'))).toBe('푸른고래님 신고');
  });
});
