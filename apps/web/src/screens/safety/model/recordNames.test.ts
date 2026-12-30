import { describe, expect, it } from 'vitest';
import { reportName, reportPageTitle } from './recordNames';

const of = (
  targetType: Parameters<typeof reportName>[0]['targetType'],
  targetNickname: string | null,
  targetWithdrawn = false,
) => ({ targetType, targetNickname, targetWithdrawn });

describe('a report by whom and what it is about', () => {
  it.each([
    [of('CHAT_MESSAGE', '푸른고래'), '푸른고래님 대화 메시지'],
    [of('PROFILE', '우리님'), '우리님 프로필'],
    [of('CHAT_MESSAGE', null, true), '탈퇴한 사용자 대화 메시지'],
    [of('PROFILE', null), '신고한 사용자 프로필'],
    // The word in place of the nickname says what was reported, so nothing is said twice.
    [of('MATCH_REQUEST', null), '매칭 요청 상대'],
    [of('CHAT_THREAD', null), '대화 상대'],
    [of('CHAT_MESSAGE', null), '채팅 메시지 상대'],
    [of('SUPPORT_TICKET', null), '문의 대상'],
  ])('%o is %s', (report, name) => {
    expect(reportName(report)).toBe(name);
    expect(reportPageTitle(report)).toBe(`${name} 신고`);
  });
});
