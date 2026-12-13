import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@repo/account-contract';
import { requestCopy } from '../../ui/model/requestCopy';

// The words of the password change (src/screens/account/README.md). The drawn sentences stay as they are (C-Q23: the
// message after the session ended sits right above the button). A member who does not know the current password logs
// out and resets it (VP-30): the reset is for a member who is not signed in, so the way there logs out first. The
// failures of the whole request have the password reset's shape (D-AS9): the capacity sentence names the action and no
// time, the limit's time is on the button.
export const passwordChangeCopy = {
  title: '비밀번호 변경',
  description: '현재 비밀번호를 확인한 뒤 새 비밀번호로 바꿔요.',
  currentLabel: '현재 비밀번호',
  currentEmpty: '현재 비밀번호를 입력해주세요.',
  currentInvalid: '현재 비밀번호가 올바르지 않습니다.',
  label: '새 비밀번호',
  placeholder: `${PASSWORD_MIN_LENGTH}~${PASSWORD_MAX_LENGTH}자 입력`,
  confirmLabel: '새 비밀번호 확인',
  confirmPlaceholder: '비밀번호를 다시 입력해주세요',
  submit: '비밀번호 변경',
  submitting: '비밀번호를 바꾸고 있어요.',
  throttledSubmit: '비밀번호 변경 제한 중',
  reauthenticate: '다시 로그인한 뒤 시도해주세요.',
  login: '다시 로그인',
  changed: {
    title: '비밀번호를 바꿨어요',
    detail: '다른 기기에서는 새 비밀번호로 다시 로그인해야 해요.',
  },
  forgot: {
    before: '현재 비밀번호가 기억나지 않나요? ',
    action: '로그아웃하고 비밀번호 재설정',
    leaving: '로그아웃하고 비밀번호 재설정으로 가고 있어요.',
    failed: '로그아웃하지 못했어요. 잠시 후 다시 시도해 주세요.',
  },
} as const;

export const passwordChangeResultCopy = {
  network: { title: '비밀번호를 바꾸지 못했어요', detail: requestCopy.network },
  server: { title: '비밀번호를 바꾸지 못했어요', detail: requestCopy.retryLater },
  capacity: { title: '비밀번호 변경이 잠시 지연되고 있어요.', detail: requestCopy.retryLater },
  throttled: { title: '비밀번호 변경 요청이 반복되어 변경이 제한됐어요.', detail: null },
} as const;
