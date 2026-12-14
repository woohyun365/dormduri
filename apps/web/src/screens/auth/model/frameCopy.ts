// The legal links under the independent-service notice of the login and signup screens.
export const legalLinkCopy = {
  name: '법적 안내',
  terms: '이용약관',
  privacy: '개인정보 처리방침',
  // Read after a link that opens a new tab.
  newTab: '새 탭에서 열기',
} as const;

// The whole text of a document over a consent (signup, reconsent).
export const legalDocumentWindowCopy = {
  eyebrow: '법적 안내 전문',
  summary: '핵심 요약',
  effective: (date: string) => `시행일 ${date}`,
  close: '문서 닫기',
} as const;

// The step bar's word for the step the member is on, read after that step's name.
export const stepBarCopy = { current: '지금 단계' } as const;

// The login state could not be confirmed on a service or account page: the
// member stays signed in and checks again; there is no logout here.
export const sessionRecoveryCopy = {
  title: '로그인 상태를 확인하지 못했어요',
  description: '연결이 안정되면 다시 확인해 주세요. 로그인 정보는 그대로 유지돼요.',
  retry: '다시 확인',
  // While the check runs: the button's words, and the sentence a screen reader hears.
  checking: '확인하고 있어요',
  checkingStatus: '로그인 상태를 다시 확인하고 있어요.',
  failedAgain: '아직 확인하지 못했어요.',
} as const;

// Signup and password reset say this of the login state over their first form.
export const sessionNoticeCopy = {
  unavailable: '로그인 상태를 확인하지 못했어요.',
  // A signed-in member who opens them goes to the arrival screen.
  redirecting: '이미 로그인했어요. 이동하고 있어요.',
} as const;

// The sheet a drawn select opens on a phone: its title from the field's name, and the close control.
export const pickerCopy = {
  title: (label: string) => `${label} 선택`,
  close: '닫기',
} as const;
