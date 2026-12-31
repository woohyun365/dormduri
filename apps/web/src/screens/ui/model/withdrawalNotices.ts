// What the ways of leaving the service say word for word (fe.ds.copy-authority): leaving by oneself
// (screens/account/model/deleteCopy.ts), and the request of a suspended or banned member
// (screens/safety/model/restrictedCopy.ts). Both are lines of a name and what happens to it (Owner 2026-12-30). Every member
// reads the same line on what a new account keeps, whatever their record holds (Owner 2026-12-27).
export const withdrawalNotices = {
  identityName: '닉네임·프로필·생활 패턴',
  identity: '바로 알아볼 수 없게 처리합니다.',
  chatsName: '주고받은 채팅',
  chats: '지우지 않으며, 상대에게는 탈퇴한 사용자로 표시됩니다.',
  rejoinName: '이어지는 기록',
  rejoin: '다시 가입해도 이용 제한과 차단 기록, 이번 시즌 참여 철회는 이어질 수 있습니다.',
  /** The box under the lines; the button is off until it is ticked. */
  agree: '위 내용을 확인했습니다',
} as const;
