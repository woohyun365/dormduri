// The legal links under the independent-service notice of the login and signup screens.
export const legalLinkCopy = {
  name: '법적 안내',
  terms: '이용약관',
  privacy: '개인정보 처리방침',
  // Read after a link that opens a new tab.
  newTab: '새 탭에서 열기',
} as const;

// The whole text of a document over a consent (signup, reconsent).
export const legalDocumentWindowCopy = { close: '문서 닫기' } as const;

// What a screen reader hears of the step bar: how far the member is, and the word after the name of the step they are on.
export const stepBarCopy = {
  current: '지금 단계',
  place: (index: number, count: number) => `${count}단계 중 ${index}단계`,
  allDone: (count: number) => `${count}단계를 모두 마쳤어요`,
} as const;

// The arrow over a question: back a question, or out of a flow whose first question it stands over.
export const flowMoveCopy = { previous: '이전', toLogin: '로그인으로 돌아가기' } as const;

// Signup, password reset and the email finding tell a screen reader this of the login state.
export const sessionNoticeCopy = {
  // A signed-in member who opens them goes to the arrival screen.
  redirecting: '이미 로그인했어요. 이동하고 있어요.',
} as const;

export { pickerCopy } from '../../ui/model/formCopy';
