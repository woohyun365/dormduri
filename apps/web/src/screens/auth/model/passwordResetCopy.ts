import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@repo/account-contract';
import { EMAIL_CODE_LENGTH } from '../../ui/model/emailCode';
import { loginCopy } from './loginCopy';
import { requestCopy } from '../../ui/model/requestCopy';

// The words of the password reset (src/screens/auth/README.md). Sentences the old reset flow showed keep their words;
// the school-email code's own words are emailCodeCopy's, the password rules' are the shared form's
// (src/screens/ui/model/formCopy.ts). Nothing here says whether the address has an account (AU-R64).

export const PASSWORD_RESET_STEPS = ['학교 이메일 인증', '새 비밀번호 변경'] as const;

export const passwordResetEmailCopy = {
  steps: '비밀번호 재설정 진행 단계',
  title: '학교 이메일 확인',
  description: '가입에 사용한 학교 이메일을 입력해요.',
  codeTitle: '인증 코드 확인',
  codeDescription: `메일에서 받은 ${EMAIL_CODE_LENGTH}자리 코드를 입력해요.`,
  requestedAddress: '요청한 주소',
  // In the mail help: why a code may not come, said of any address and not of the typed one.
  helpUnregistered: `가입한 적이 없는 이메일이면 코드가 오지 않아요. 아래 ${loginCopy.signup}를 이용해요.`,
  backToLogin: '로그인으로 돌아가기',
  noAccount: '아직 계정이 없다면',
  // The one name of the signup action across screens (fe.ds.copy-style).
  signup: loginCopy.signup,
  restart: {
    title: '인증 시간이 만료됐어요',
    detail: '학교 이메일 인증부터 다시 진행해 주세요.',
  },
} as const;

export const newPasswordCopy = {
  title: '새 비밀번호 만들기',
  description: '기존과 다른 비밀번호를 입력해요.',
  label: '새 비밀번호',
  placeholder: `${PASSWORD_MIN_LENGTH}~${PASSWORD_MAX_LENGTH}자 입력`,
  confirmLabel: '비밀번호 확인',
  confirmPlaceholder: '비밀번호를 다시 입력해주세요',
  submit: '새 비밀번호 저장',
  submitting: '새 비밀번호를 저장하고 있어요.',
  throttledSubmit: '비밀번호 변경 제한 중',
} as const;

// The same shape as the signup's: the capacity sentence names this screen's own action and no time (Owner 2026-12-12),
// the limit's time is on the button.
export const newPasswordResultCopy = {
  network: { title: '새 비밀번호를 저장하지 못했어요', detail: requestCopy.network },
  server: { title: '새 비밀번호를 저장하지 못했어요', detail: requestCopy.retryLater },
  capacity: { title: '비밀번호 변경이 잠시 지연되고 있어요.', detail: requestCopy.retryLater },
  throttled: { title: '비밀번호 변경 요청이 반복되어 변경이 제한됐어요.', detail: null },
} as const;

export const passwordResetCompleteCopy = {
  title: '비밀번호가 변경됐어요',
  description: '새 비밀번호로 다시 로그인해 주세요.',
  login: '로그인하기',
} as const;
