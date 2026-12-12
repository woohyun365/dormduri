import { requestCopy } from './requestCopy';
import { MAX_SIGNUP_AGE_YEARS, MIN_SIGNUP_AGE_YEARS } from './signupAccount';

// The words of the five signup steps (src/screens/auth/README.md). Sentences the old signup flow showed keep their
// words; tests and stories import these instead of repeating them. The school-email code's own words are
// emailCodeCopy's, the password rules' are the shared form's (src/screens/ui/model/formCopy.ts).

export const signupFlowCopy = {
  steps: '회원가입 진행 단계',
  previous: '이전',
  next: '다음 단계',
  // One caution line, as on the login screen: signup works either way.
  sessionUnavailable: '로그인 상태를 확인하지 못했어요.',
  // A signed-in member who opens signup goes to the arrival screen.
  redirecting: '이미 로그인했어요. 이동하고 있어요.',
} as const;

export const signupEmailCopy = {
  title: '이메일 인증',
  description: '강원대학교 이메일로 인증해주세요',
  // In the mail help: why a code may not come, said of any address and not of the typed one (AU-R39).
  helpRegistered:
    '이미 가입한 이메일이면 코드가 오지 않아요. 아래 로그인이나 비밀번호 찾기를 이용해요.',
  existingAccount: {
    before: '이미 계정이 있다면 ',
    login: '로그인',
    middle: '이나 ',
    reset: '비밀번호 찾기',
    after: '를 이용해요.',
  },
  // The service answered at the last step that the address already has an account (another tab finished signup).
  registered: {
    title: '이미 가입된 이메일이에요',
    detail: '가입한 비밀번호로 로그인해 주세요.',
    login: '로그인하기',
  },
  proofExpired: {
    title: '학교 이메일 인증이 만료됐어요',
    detail: '학교 이메일을 다시 인증해 주세요.',
  },
  verifiedEmail: '인증된 학교 이메일',
  verifiedBadge: '인증 완료',
  reenter: '다른 이메일로 인증하기',
} as const;

// The collection consent item says what the law asks to tell at consent (purpose, items, period, the right to refuse
// and what refusing costs: Personal Information Protection Act 15(2)) in one sentence, with the rows behind a toggle.
// The items, the period, what is kept apart and the right to refuse are the active consent document's own facts;
// signupConsentDocument.test.ts compares them with the seed document, so a new version of it fails there first.
export const signupConsentCopy = {
  title: '필수 항목 확인',
  description: '각 내용을 확인한 뒤 필수 항목에 동의해요.',
  all: '필수 항목 모두 동의',
  required: '[필수]',
  age: '만 14세 이상이에요',
  terms: '이용약관 동의',
  termsSummary: '서비스를 이용할 때 알아두고 지켜야 할 내용을 확인해요.',
  collection: '개인정보 수집·이용 동의',
  collectionSummary:
    '가입·매칭·신고 처리에 이메일·학교 정보·프로필을 쓰고 탈퇴 때까지 보관해요. 동의하지 않을 수 있지만, 그러면 가입할 수 없어요.',
  collectionToggle: '수집 내용 자세히',
  collectionDetails: {
    purpose: { term: '목적', detail: '계정 생성, 룸메이트 탐색·매칭, 신고·문의 처리' },
    items: { term: '항목', detail: '이메일·비밀번호·닉네임·성별·캠퍼스·단과대·출생연도' },
    period: {
      term: '보유기간',
      detail: '회원 탈퇴 또는 처리 목적 달성 시 지체 없이 파기합니다.',
    },
    keptApart: {
      term: '별도 보관',
      detail:
        '신고·분쟁·법령상 보존이 필요한 정보는 개인정보 처리방침의 제한 보존 기준에 따라 분리 보관 후 파기합니다.',
    },
    refusal: {
      term: '거부 시',
      detail: '동의하지 않을 권리가 있어요. 동의하지 않으면 가입할 수 없어요.',
    },
  },
  view: '내용 보기',
  privacyTitle: '개인정보 처리방침',
  privacyBody: '내 정보가 어떻게 이용되고 보호되는지 확인해요.',
  privacyOpen: '보기',
  incomplete: '필수 확인·동의 항목을 모두 선택해 주세요.',
  loading: { title: '필수 내용을 불러오고 있어요.', detail: '잠시만 기다려 주세요.' },
  loadFailed: {
    title: '필수 문서를 불러오지 못해 지금은 가입할 수 없어요',
    detail: '잠시 후 다시 불러와 주세요.',
    retry: '다시 불러오기',
  },
  // A document version changed between the consent and the submit (LB-R11).
  stale: {
    title: '동의 내용이 변경됐어요',
    detail: '최신 내용을 확인하고 다시 동의해 주세요.',
  },
  document: {
    eyebrow: '법적 안내 전문',
    summary: '핵심 요약',
    effective: (date: string) => `시행일 ${date}`,
    close: '문서 닫기',
  },
} as const;

export const signupCredentialsCopy = {
  title: '로그인 정보 만들기',
  description: '닉네임과 비밀번호를 설정해요.',
  nicknameLabel: '닉네임',
  nicknamePlaceholder: '한글 또는 영문 2~8자',
  nicknameHint: '한글·영문 2~8자, 숫자 조합 가능',
  nicknameCheck: '중복 확인',
  nicknameChecked: '확인 완료',
  nicknameChecking: '닉네임을 확인하고 있어요.',
  nicknameAvailable: '사용할 수 있는 닉네임이에요.',
  nicknameEdited: '닉네임을 수정했어요. 다시 확인해 주세요.',
  nicknameUnchecked: '닉네임 중복 확인을 완료해 주세요.',
  nicknameTaken: '이미 사용 중인 닉네임입니다.',
  nicknameUnavailable: '닉네임을 확인하지 못했어요',
  passwordLabel: '비밀번호',
  passwordPlaceholder: '10자 이상 입력',
  confirmLabel: '비밀번호 확인',
  confirmPlaceholder: '비밀번호 다시 입력',
  submit: '계속하기',
} as const;

export const signupAcademicCopy = {
  title: '학적 정보를 확인해요',
  description: '캠퍼스와 기본 정보를 입력해요.',
  fixed: '캠퍼스·성별은 가입 후 변경할 수 없어요.',
  campusLabel: '캠퍼스',
  // Matching is Chuncheon only for now, signup is not (profile-matching PM-R31).
  outsideChuncheon: (campus: string) =>
    `${campus}는 지금 매칭 서비스를 제공하지 않아요. 가입은 할 수 있어요.`,
  genderLabel: '성별',
  collegeLabel: '단과대',
  collegeHint: '선택한 캠퍼스의 소속 단과대를 선택해요.',
  collegePlaceholder: '단과대를 선택해요',
  collegeNeedsCampus: '캠퍼스를 먼저 선택해요',
  birthYearLabel: '출생연도',
  birthYearHint: `만 ${MIN_SIGNUP_AGE_YEARS}세부터 만 ${MAX_SIGNUP_AGE_YEARS}세까지 선택할 수 있어요.`,
  birthYearPlaceholder: '출생연도를 선택해요',
  birthYearOption: (year: number) => `${year}년`,
  campusRequired: '캠퍼스를 선택해주세요.',
  genderRequired: '성별을 선택해주세요.',
  collegeRequired: '단과대를 선택해주세요.',
  collegeUnavailable: '선택한 캠퍼스의 단과대를 다시 선택해주세요.',
  birthYearRequired: '출생연도를 선택해주세요.',
  submit: '가입하기',
  submitting: '가입하고 있어요.',
  throttledSubmit: '가입 제한 중',
} as const;

// The submit that failed as a whole: what was typed stays and the button is for another try. The capacity sentence has
// the login screen's shape with this screen's own action (Owner 2026-12-12): no time, and the button rests for the
// wait the service gave. The submission limit (429) holds the button with its exact time left, like the login's.
export const signupResultCopy = {
  network: { title: '가입을 완료하지 못했어요', detail: requestCopy.network },
  server: { title: '가입을 완료하지 못했어요', detail: requestCopy.retryLater },
  capacity: { title: '가입이 잠시 지연되고 있어요.', detail: requestCopy.retryLater },
  throttled: { title: '가입 요청이 반복되어 가입이 제한됐어요.', detail: null },
} as const;

export const signupExitCopy = {
  title: '가입을 그만둘까요?',
  description: '이 탭에 입력한 정보가 삭제돼요.',
  stay: '계속 작성',
  leave: '나가기',
} as const;

export const signupCompleteCopy = {
  title: '가입을 마쳤어요',
  greeting: (nickname: string) => `${nickname}님, 이제 시작해볼까요?`,
  nextTitle: '이어서 이렇게 준비해요',
  next: [
    { title: '현재 시즌 확인', body: '일정을 확인하고, 시즌에 맞춰 준비해요.' },
    { title: '시즌에 맞춰 시작', body: '일정에 맞춰 시즌 프로필을 등록하고, 룸메를 탐색해요.' },
  ],
  submit: '시작하기',
} as const;
