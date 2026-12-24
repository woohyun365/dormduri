import { CODE_RESEND_WAIT_SECONDS, EMAIL_CODE_LENGTH, type EmailCodeNotice } from './emailCode';
import { requestCopy } from './requestCopy';

// The words of the email code step signup, password reset, the email finding, the recovery address and the account's
// password change share. Asking for a code answers the same for an address that gets no mail (an address already
// registered at signup, an unknown one at password reset or the email finding; AU-R39, AU-R64, AU-R160), so no sentence
// here says that a mail was sent: the screen says a code was asked for, and the help names the reason a mail may not
// come without saying anything about the typed address.
export const emailCodeCopy = {
  emailLabel: '학교 이메일',
  emailPlaceholder: 'example@kangwon.ac.kr',
  request: '인증 코드 받기',
  requesting: '인증 코드를 요청하고 있어요.',
  codeLabel: '인증 코드',
  codePlaceholder: `${EMAIL_CODE_LENGTH}자리 인증 코드`,
  resend: '재전송',
  // Why the resend button holds, for a screen reader; the button shows the time left.
  resendWait: (time: string) => `${time} 뒤에 다시 보낼 수 있어요.`,
  verify: '인증 확인',
  verifying: '인증 코드를 확인하고 있어요.',
  codeLeft: `${requestCopy.remaining}:`,
  codeRequired: '인증 코드를 입력해 주세요.',
  codeTooShort: `${EMAIL_CODE_LENGTH}자리 인증 코드를 모두 입력해 주세요.`,
  codeInvalid: '인증 코드가 올바르지 않습니다.',
  codeExpired: '인증 시간이 만료됐어요. 새 인증 코드를 받아주세요.',
  help: {
    title: '인증 메일이 보이지 않나요?',
    spam: '스팸함에도 없다면 이메일 주소를 확인해 주세요.',
    resend: `${CODE_RESEND_WAIT_SECONDS}초가 지나면 재전송으로 새 코드를 받을 수 있어요.`,
    reenter: '이메일 다시 입력',
  },
  notice: {
    'request-network': { title: '인증 코드를 보내지 못했어요', detail: requestCopy.network },
    'request-server': { title: '인증 코드를 보내지 못했어요', detail: requestCopy.retryLater },
    'request-wait': { title: '잠시 후 다시 요청할 수 있어요', detail: null },
    // The beta allowlist's refusal (Owner 2026-12-16): the one answer that does say something of the typed address.
    'request-not-invited': {
      title: '베타 기간에는 초대받은 계정만 가입할 수 있어요',
      detail: '초대받은 학교 이메일로 다시 시도해 주세요.',
    },
    'verify-network': { title: '인증 코드를 확인하지 못했어요', detail: requestCopy.network },
    'verify-server': { title: '인증 코드를 확인하지 못했어요', detail: requestCopy.retryLater },
    'verify-wait': { title: '잠시 후 다시 확인할 수 있어요', detail: null },
    'attempts-exhausted': {
      title: '인증 코드를 다시 받아 주세요',
      detail: '새 코드로 다시 인증해 주세요.',
    },
    'requested-again': {
      title: '새 인증 코드를 요청했어요',
      detail: '메일에서 새 코드를 확인해 주세요.',
    },
  } satisfies Record<EmailCodeNotice, { title: string; detail: string | null }>,
} as const;
