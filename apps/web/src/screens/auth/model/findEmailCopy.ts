import type { QuestionTitle } from './question';

// The words of the email finding (Owner 2026-12-16, 2026-12-21). As at the password reset, the
// code is asked for the typed address and the step answers the same whether or not it is a member's recovery address
// (AU-R160), so the screen never says whether an account exists; only a right code shows the login address.
export const findEmailCopy = {
  title: ['복구 이메일을', '알려 주세요'] satisfies QuestionTitle,
  label: '복구 이메일',
  placeholder: 'name@example.com',
  addressFormat: '이메일 주소 형식을 확인해 주세요.',
  helpUnregistered: '복구 이메일로 등록하지 않은 주소면 코드가 오지 않아요.',
  found: {
    title: ['이 이메일로', '가입했어요'] satisfies QuestionTitle,
    label: '돔두리 로그인 이메일',
    login: '로그인하기',
    reset: '비밀번호 찾기',
  },
  noRecovery: { before: '등록하지 않았다면 ', faq: '자주 묻는 질문', after: '을 봐 주세요.' },
} as const;
