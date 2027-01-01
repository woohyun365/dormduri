import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@repo/account-contract';

// The words of the form parts the auth and account screens share (src/screens/ui/form). The password rules
// are the new-password policy of docs/policies/authentication.md (AU-R136~R144).
export const passwordVisibilityCopy = {
  show: '비밀번호 보기',
  hide: '비밀번호 숨기기',
} as const;

export const passwordRuleCopy = {
  name: '비밀번호 조건',
  length: `${PASSWORD_MIN_LENGTH}~${PASSWORD_MAX_LENGTH}자`,
  characters: '영문·숫자·기호만',
  noSpace: '공백 없음',
  notEmail: '이메일 정보와 다름',
  confirmMatch: '비밀번호 확인 일치',
  state: { unchecked: '확인 전', met: '충족', unmet: '확인 필요' },
} as const;

// The service refused a new password: by the policy, which checks more than the rules above, or as the one in use now.
export const newPasswordRefusalCopy = {
  policy: '다른 비밀번호를 입력해 주세요.',
  unchanged: '지금 비밀번호와 다른 비밀번호를 입력해 주세요.',
} as const;

// The window a drawn select opens on a phone: its title from the field's name, and the close control.
export const pickerCopy = {
  title: (label: string) => `${label} 선택`,
  close: '닫기',
} as const;
