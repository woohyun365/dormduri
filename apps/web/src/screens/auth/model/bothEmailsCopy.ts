import type { QuestionTitle } from './question';

// The words of a login with two addresses, the school's and the one in daily use, and of a signup with either a school
// address or a signup code (Owner 2027-01-02). The screens say them where `BothEmails` is on.

export const bothEmailsLoginCopy = {
  description: '학교 이메일이나 자주 쓰는 이메일로 로그인해요.',
  emailLabel: '이메일',
  signup: '가입하기',
} as const;

/** The line beside the panel. Word joiners keep 수면·생활습관 on one line, as in `serviceIntro`. */
export const bothEmailsIntro =
  '같은 기숙사 학생끼리 수면⁠·⁠생활습관을 비교하고, 대화해 본 뒤 룸메이트를 정해요.';

/** Which way a member signs up. */
export type SignupWay = 'school-email' | 'signup-code';

export const signupStartCopy = {
  title: ['학교 이메일이', '있나요?'] satisfies QuestionTitle,
  options: [
    { value: 'school-email', label: '있어요', hint: '@kangwon.ac.kr 이메일로 가입해요' },
    { value: 'signup-code', label: '아직 없어요', hint: '신입생은 가입 코드로 가입해요' },
  ],
  required: '하나를 골라 주세요.',
} as const;

export const signupCodeCopy = {
  title: ['가입 코드를', '적어 주세요'] satisfies QuestionTitle,
  label: '가입 코드',
  hint: '돔두리 안내 글에 있어요.',
  required: '가입 코드를 입력해 주세요.',
  // One sentence for a code that is wrong, closed or full: it does not say which.
  unusable: '지금 쓸 수 없는 코드예요. 안내 글의 코드를 다시 확인해 주세요.',
  checking: '가입 코드를 확인하고 있어요.',
} as const;

// The address in daily use, which logs in and finds the password.
export const loginEmailCopy = {
  title: ['자주 쓰는 이메일을', '알려 주세요'] satisfies QuestionTitle,
  label: '자주 쓰는 이메일',
  placeholder: 'example@gmail.com',
  hint: '로그인과 비밀번호 찾기에 써요.',
  verifiedTitle: ['자주 쓰는 이메일을', '인증했어요'] satisfies QuestionTitle,
  verifiedEmail: '인증된 자주 쓰는 이메일',
  // In the mail help, said of any address: one in use gets a mail that says so in place of a code.
  helpRegistered:
    '이미 가입한 이메일이면 코드 대신 안내 메일이 가요. 아래 로그인이나 비밀번호 찾기를 이용해요.',
  // Asked once of a member who signed up before there were two addresses.
  offer: {
    title: ['자주 쓰는 이메일도', '등록할까요?'] satisfies QuestionTitle,
    hint: '이 이메일로도 로그인하고 비밀번호를 찾을 수 있어요.',
    later: '나중에 할게요',
    helpRegistered: '다른 계정에서 쓰는 이메일이면 코드 대신 안내 메일이 가요.',
  },
} as const;

/** A campus where looking for a roommate does not open in a term; from the dates the operators set. */
export const campusNotOpen = (campus: string, term: 1 | 2) =>
  `${campus}는 ${term}학기에 룸메이트 찾기를 열지 않아요.`;

/** The last day a member who came by a signup code confirms the school address, as a calendar day ('2027-03-30'). */
export function schoolEmailDue(day: string): string {
  const [, month, date] = day.split('-').map(Number);
  return `${month}월 ${date}일까지 학교 이메일을 확인해 주세요.`;
}
