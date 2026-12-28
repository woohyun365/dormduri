// What the ways of leaving the service say word for word (fe.ds.copy-authority). `rejoin` is on both: leaving by oneself
// (screens/account/model/deleteCopy.ts), which says `identity` in its own two columns, and the request of a suspended or
// banned member (screens/safety/model/restrictedCopy.ts), which takes both lines. Every member reads the same line on signing up again, whatever their record
// holds (Owner 2026-12-27).
export const withdrawalNotices = {
  identity: '닉네임·프로필·생활 패턴을 바로 알아볼 수 없게 처리합니다. 되돌릴 수 없습니다.',
  rejoin: '다시 가입해도 이용 제한과 차단 기록, 이번 시즌 참여 철회는 이어질 수 있습니다.',
} as const;
