/** The five tabs of the service, in their order (Owner 2027-01-02). */
export const shellTabs = ['home', 'find', 'talks', 'stories', 'profile'] as const;

export type ShellTab = (typeof shellTabs)[number];

// Words of the frame every page after the login stands in (screens/ui/shell).
export const shellCopy = {
  tabsName: '주요 화면',
  tabs: {
    home: '홈',
    find: '찾기',
    talks: '대화',
    stories: '이야기',
    profile: '프로필',
  } satisfies Record<ShellTab, string>,
  waitingTalks: (count: number) => `확인할 대화 ${count}개`,
} as const;
