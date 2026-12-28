import { loadCopy } from './loadCopy';

// Words of the activity area's shared pieces: the help center's menu from lg, the bar's icon links with the bell's window
// and the page's way back.
export const activityCopy = {
  menuName: '고객센터 메뉴',
  notifications: '알림',
  notices: '공지',
  support: '고객센터',
  inquiries: '내 문의',
  records: '신고·제재 기록',
  blocks: '차단 관리',
  me: '내 정보',
  settings: '설정',
  unread: (count: number) => `안 읽은 알림 ${count}개`,
  // The newest notifications in a window under the bell.
  window: {
    load: loadCopy('알림을'),
    close: '닫기',
    all: '전체 보기',
  },
  back: '이전 화면으로',
  // The pages above this one, over its title (screen readers hear it).
  trail: '현재 위치',
  login: '로그인',
  // The list beside a detail page from 2xl.
  pane: {
    load: loadCopy('목록을'),
    failed: '목록을 불러오지 못했어요.',
    all: '목록 전체 보기',
  },
} as const;
