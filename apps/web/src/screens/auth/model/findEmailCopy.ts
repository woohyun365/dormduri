import { EMAIL_CODE_LENGTH } from '../../ui/model/emailCode';

// The words of the email finding (Owner 2026-12-16, 2026-12-21). As at the password reset, the
// code is asked for the typed address and the step answers the same whether or not it is a member's recovery address
// (AU-R160), so the screen never says whether an account exists; only a right code shows the login address.
export const findEmailCopy = {
  title: '이메일 찾기',
  description:
    '등록한 복구 이메일로 인증 코드를 보내 드려요. 코드를 확인하면 로그인 이메일을 알려 드려요.',
  label: '복구 이메일',
  placeholder: 'name@example.com',
  addressFormat: '이메일 주소 형식을 확인해 주세요.',
  codeTitle: '인증 코드 확인',
  codeDescription: `복구 이메일로 받은 ${EMAIL_CODE_LENGTH}자리 코드를 입력해요.`,
  requestedAddress: '받는 주소',
  helpUnregistered: '복구 이메일로 등록하지 않은 주소면 코드가 오지 않아요.',
  found: {
    title: '로그인 이메일을 찾았어요',
    description: '이 주소로 로그인해 주세요.',
    label: '로그인 이메일',
    login: '로그인하기',
    reset: '비밀번호도 생각나지 않나요?',
    resetLink: '비밀번호 찾기',
  },
  backToLogin: '로그인으로 돌아가기',
  noRecovery: '복구 이메일을 등록하지 않았다면',
  faq: '자주 묻는 질문 보기',
} as const;
