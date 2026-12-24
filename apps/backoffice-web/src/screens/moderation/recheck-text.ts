import type { NicknameRecheck } from '@repo/shared/backoffice';

/** What a check of every nickname found, in one sentence. */
export function recheckText({ checkedCount, openedCount, clearedCount }: NicknameRecheck): string {
  const checked = `닉네임 ${checkedCount.toLocaleString('ko-KR')}개를 다시 검사했습니다.`;
  return openedCount || clearedCount
    ? `${checked} 새로 걸린 닉네임 ${openedCount}개, 저절로 풀린 닉네임 ${clearedCount}개입니다.`
    : `${checked} 달라진 것이 없습니다.`;
}
