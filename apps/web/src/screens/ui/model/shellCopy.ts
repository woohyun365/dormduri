/** The tabs of the service, in their order (Owner 2027-01-02). */
export const shellTabs = ['home', 'find', 'talks', 'matches', 'profile'] as const;

export type ShellTab = (typeof shellTabs)[number];

// Words of the frame every page after the login stands in (screens/ui/shell).
export const shellCopy = {
  tabsName: '주요 화면',
  back: '뒤로 가기',
  tabs: {
    home: '홈',
    find: '찾기',
    talks: '대화',
    matches: '매칭',
    profile: '프로필',
  } satisfies Record<ShellTab, string>,
  waiting: {
    talks: (count: number) => `안 읽은 대화 ${count}개`,
    matches: (count: number) => `답할 요청 ${count}건`,
  },
} as const;
