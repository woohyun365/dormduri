// Words of the activity area's shared pieces: the menu beside the page from lg, the bar's icon links and the
// page's way back.
export const activityCopy = {
  menuName: '내 활동 메뉴',
  heading: '내 활동',
  safetyHeading: '안전',
  notifications: '알림',
  notices: '공지',
  support: '고객센터',
  records: '신고·제재 기록',
  blocks: '차단 관리',
  me: '내 정보',
  settings: '설정',
  unread: (count: number) => `안 읽은 알림 ${count}개`,
  back: '이전 화면으로',
  // The pages above this one, over its title (screen readers hear it).
  trail: '현재 위치',
  login: '로그인',
  // The list beside a detail page from 2xl.
  pane: {
    loading: '목록을 불러오고 있어요.',
    done: '목록을 불러왔어요.',
    failed: '목록을 불러오지 못했어요.',
    all: '목록 전체 보기',
  },
} as const;
