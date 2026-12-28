// The arrival screen's words (/account): where a signed-in member lands until the Main screen opens.
// The title names the whole service, not one feature, and the line under it only asks to wait (Owner 2026-12-12:
// "'서비스 준비중이에요' 같은 표현", "설명도 간략하게 '첫 시작까지 잠시만 기다려주세요'처럼").
export const arrivalCopy = {
  title: '서비스 준비 중이에요',
  description: '첫 시작까지 잠시만 기다려 주세요.',
  /** The link to every notice; a screen reader hears of what. */
  all: '모두 보기',
  allNotices: '공지 모두 보기',
  /** What a screen reader calls the list, apart from the notice band under the bar. */
  latestNotices: '최근 공지',
} as const;
