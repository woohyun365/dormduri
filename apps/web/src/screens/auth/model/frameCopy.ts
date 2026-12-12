// The split frame's brand panel: the landing hero lines as they are (screens/landing/model/landingCopy.ts
// heroTitle and body), copied because a feature does not import another feature's model.
export const authBrandPanelCopy = {
  lead: '기숙사 룸메이트,',
  accent: '생활패턴',
  rest: '부터 맞춰 보고 정해요',
  body: '학교 이메일로 인증한 같은 기숙사 학생끼리 수면⁠·⁠생활습관을 항목별로 비교하고, 대화해 본 뒤 매칭을 정해요.',
} as const;

// The legal links under the independent-service notice of the login and signup screens.
export const legalLinkCopy = {
  name: '법적 안내',
  terms: '이용약관',
  privacy: '개인정보 처리방침',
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
  failedAgain: '아직 확인하지 못했어요. 잠시 후 다시 확인해 주세요.',
} as const;
