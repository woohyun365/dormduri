import {
  DISPLAY_IDENTITY_NICKNAME_MAX_LENGTH,
  DISPLAY_IDENTITY_NICKNAME_MIN_LENGTH,
  PASSWORD_MIN_LENGTH,
  validateKnuEmailFormat,
} from '@repo/account-contract';
import { requestCopy } from '../../ui/model/requestCopy';
import { flowMoveCopy } from './frameCopy';
import type { QuestionTitle } from './question';
import { MAX_SIGNUP_AGE_YEARS, MIN_SIGNUP_AGE_YEARS } from './signupAccount';

// The words of the nine signup questions, over five steps (src/screens/auth/README.md). Sentences the old signup flow showed keep their
// words; tests and stories import these instead of repeating them. The school-email code's own words are
// emailCodeCopy's, the password rules' are the shared form's (src/screens/ui/model/formCopy.ts).

const NICKNAME_LENGTH = `${DISPLAY_IDENTITY_NICKNAME_MIN_LENGTH}~${DISPLAY_IDENTITY_NICKNAME_MAX_LENGTH}자`;

export const signupFlowCopy = {
  steps: '회원가입 진행 단계',
  previous: flowMoveCopy.previous,
  next: '다음',
} as const;

export const signupEmailCopy = {
  title: ['학교 이메일을', '알려 주세요'] satisfies QuestionTitle,
  description: '강원대학교 이메일로 인증해 주세요',
  // In the mail help: why a code may not come, said of any address and not of the typed one (AU-R39).
  helpRegistered:
    '이미 가입한 이메일이면 코드가 오지 않아요. 아래 로그인이나 비밀번호 찾기를 이용해요.',
  existingAccount: {
    before: '이미 계정이 있다면 ',
    login: '로그인',
    reset: '비밀번호 찾기',
  },
  // The member came back to an address that is verified.
  verifiedTitle: ['학교 이메일을', '인증했어요'] satisfies QuestionTitle,
  // The service answered at the last step that the address already has an account (another tab finished signup).
  registered: {
    title: '이미 가입된 이메일이에요',
    detail: '가입한 비밀번호로 로그인해 주세요.',
  },
  proofExpired: {
    title: '학교 이메일 인증이 만료됐어요',
    detail: '학교 이메일을 다시 인증해 주세요.',
  },
  // The words the first step's field already has for an address that is not the school's.
  notSchoolEmail: validateKnuEmailFormat('-'),
  verifiedEmail: '인증된 학교 이메일',
  reenter: '다른 이메일로 인증하기',
} as const;

// The collection consent item says what the law asks to tell at consent (purpose, items, period, the right to refuse
// and what refusing costs: Personal Information Protection Act 15(2)) in one sentence; the whole
// consent document opens beside it. signupConsentDocument.test.ts holds the sentence to the seed document.
export const signupConsentCopy = {
  title: ['필수 항목에', '동의해 주세요'] satisfies QuestionTitle,
  all: '모두 동의',
  required: '[필수]',
  age: '만 14세 이상입니다',
  terms: '이용약관 동의',
  collection: '개인정보 수집·이용 동의',
  collectionSummary:
    '가입·매칭·신고 처리에 이메일·학교 정보·프로필을 쓰고 탈퇴 때까지 보관합니다. 동의하지 않을 수 있지만, 그러면 가입할 수 없습니다.',
  view: '보기',
  privacyTitle: '개인정보 처리방침',
  incomplete: '필수 확인·동의 항목을 모두 선택해 주세요.',
  loading: { title: '필수 내용을 불러오고 있어요.' },
  slow: '필수 내용을 불러오는 데 시간이 걸리고 있어요.',
  loaded: '필수 내용을 불러왔어요.',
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
} as const;

export const signupCredentialsCopy = {
  nicknameTitle: ['닉네임을', '정해 주세요'] satisfies QuestionTitle,
  nicknameLabel: '닉네임',
  nicknamePlaceholder: `한글 또는 영문 ${NICKNAME_LENGTH}`,
  nicknameHint: '다음을 누르면 쓸 수 있는지 확인해요.',
  // For a screen reader; a nickname that breaks a rule is told at the field.
  nicknameRule: `한글·영문 ${NICKNAME_LENGTH}, 숫자 조합 가능`,
  nicknameChecking: '닉네임을 확인하고 있어요.',
  nicknameTaken: '이미 사용 중인 닉네임이에요.',
  nicknameNotAllowed: '닉네임에 사용할 수 없는 단어가 포함되어 있어요.',
  nicknameRefused: '사용할 수 없는 닉네임이에요. 다른 닉네임을 입력해 주세요.',
  nicknameUnavailable: '닉네임을 확인하지 못했어요',
  passwordTitle: ['비밀번호를', '만들어 주세요'] satisfies QuestionTitle,
  password: {
    label: '비밀번호',
    placeholder: `${PASSWORD_MIN_LENGTH}자 이상`,
    confirmLabel: '비밀번호 확인',
    confirmPlaceholder: '한 번 더',
  },
} as const;

export const signupAcademicCopy = {
  campusTitle: ['어느 캠퍼스에', '다녀요?'] satisfies QuestionTitle,
  genderTitle: ['성별을', '골라 주세요'] satisfies QuestionTitle,
  schoolTitle: ['단과대와 출생연도를', '골라 주세요'] satisfies QuestionTitle,
  // Under the campus and the gender.
  fixed: '가입 후 변경할 수 없어요.',
  // Matching is Chuncheon only for now, signup is not (profile-matching PM-R31).
  outsideChuncheon: (campus: string) =>
    `${campus}는 지금 매칭 서비스를 제공하지 않아요. 가입은 할 수 있어요.`,
  collegeLabel: '단과대',
  collegePlaceholder: '단과대를 선택해요',
  collegeNeedsCampus: '캠퍼스를 먼저 선택해요',
  birthYearLabel: '출생연도',
  birthYearHint: `만 ${MIN_SIGNUP_AGE_YEARS}세부터 만 ${MAX_SIGNUP_AGE_YEARS}세까지 선택할 수 있어요.`,
  birthYearPlaceholder: '출생연도를 선택해요',
  birthYearOption: (year: number) => `${year}년`,
  campusRequired: '캠퍼스를 선택해 주세요.',
  genderRequired: '성별을 선택해 주세요.',
  collegeRequired: '단과대를 선택해 주세요.',
  collegeUnavailable: '선택한 캠퍼스의 단과대를 다시 선택해 주세요.',
  birthYearRequired: '출생연도를 선택해 주세요.',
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
  capacity: { title: '가입이 잠시 지연되고 있어요', detail: requestCopy.retryLater },
  throttled: { title: '가입 요청이 반복되어 가입이 제한됐어요', detail: null },
} as const;

export const signupExitCopy = {
  title: '가입을 그만둘까요?',
  description: '입력한 정보가 사라져요.',
  stay: '계속 작성',
  leave: '나가기',
} as const;

export const signupCompleteCopy = {
  title: '가입을 마쳤어요',
  greeting: (nickname: string) => `${nickname}님, 이제 시작해볼까요?`,
  submit: '시작하기',
} as const;
