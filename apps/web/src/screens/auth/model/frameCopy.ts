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

// Signup, password reset and the email finding tell a screen reader this of the login state.
export const sessionNoticeCopy = {
  // A signed-in member who opens them goes to the arrival screen.
  redirecting: '이미 로그인했어요. 이동하고 있어요.',
} as const;

export { pickerCopy } from '../../ui/model/formCopy';
