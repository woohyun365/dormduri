import { AUTH_KEPT_SESSION_DAYS } from '@repo/account-contract';
import { requestCopy } from '../../ui/model/requestCopy';
import { serviceInquiryAddress } from '../../ui/model/serviceNotices';

// The words of the login screen (src/screens/auth/README.md). The
// sentences the old login flow showed keep their words. The capacity sentence names the screen's own action
// instead of the API's '비밀번호 처리' (Owner 2026-12-12); signup and password change say theirs the same way. Tests
// and stories import these instead of repeating the words.
export const loginCopy = {
  title: '로그인',
  description: '가입한 학교 이메일로 접속해요.',
  // The fields' names, which stand in them as their placeholders. An address that is not a school one is not refused.
  emailLabel: '학교 이메일',
  passwordLabel: '비밀번호',
  keepSignedIn: `로그인 유지(최대 ${AUTH_KEPT_SESSION_DAYS}일)`,
  keepSignedInHint: '개인 기기에서만 권장해요',
  submit: '로그인',
  // Read by a screen reader while the request runs and after it succeeds.
  submitting: '로그인 중이에요.',
  redirecting: '로그인했어요. 이동하고 있어요.',
  // The locked button carries the time left (Owner 2026-12-09): '계정 잠금 중 · 남은 시간 4:32'. Too many requests from one
  // network (429, the login IP limits) hold the button the same way with their exact time left (Owner 2026-12-12).
  lockedSubmit: '계정 잠금 중',
  throttledSubmit: '로그인 제한 중',
  remaining: requestCopy.remaining,
  // The address is not a mail address at all; whether it is a member's is the service's answer (invalidCredentials).
  emailFormat: '이메일 주소를 정확히 입력해 주세요.',
  invalidCredentials: '이메일 또는 비밀번호를 확인해 주세요',
  locked: '반복된 로그인 실패로 계정이 잠겼어요',
  throttled: '로그인 요청이 반복되어 로그인이 제한됐어요',
  // Password hashing over capacity (503, AU-R120). The service's wait is about the queue's two seconds and no
  // lock, so the screen names no time (Owner 2026-12-12); the button rests for that wait without a count.
  capacity: '로그인이 잠시 지연되고 있어요',
  retryLater: requestCopy.retryLater,
  // A suspended or banned account refused after the right password (AU-R40): only an API without the restricted session
  // answers so, as any other lets the member in to the restriction's page. One line and the inquiry address, which is
  // text, not a link.
  restricted: '이용이 정지된 계정입니다',
  restrictedInquiry: `문의는 ${serviceInquiryAddress}로 보내 주세요.`,
  // A login that did not reach the service or that it could not answer, and what to do then.
  failed: '로그인하지 못했어요',
  network: requestCopy.network,
  server: requestCopy.retryLater,
  passwordResetComplete: {
    title: '비밀번호가 변경됐어요',
    description: '새 비밀번호로 다시 로그인해 주세요.',
  },
  findEmail: '이메일 찾기',
  findPassword: '비밀번호 찾기',
  // To the help center, which opens without a login and has the address to write to. Named by where it goes, so that it
  // is not read as finding the login email (Owner 2026-12-21).
  helpCenter: '고객센터',
  noAccount: '처음이신가요?',
  // The one name of the signup action across screens (fe.ds.copy-style).
  signup: '학교 이메일로 시작하기',
} as const;
