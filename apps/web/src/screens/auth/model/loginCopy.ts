// The words of the login screen (the confirmed screens C-explore r15, src/screens/auth/README.md). The
// sentences the old login flow showed keep their words; the capacity sentence is the API's own. Tests and
// stories import these instead of repeating the words.
export const loginCopy = {
  title: '로그인',
  description: '가입한 학교 이메일로 접속해요.',
  emailLabel: '이메일',
  emailPlaceholder: 'example@kangwon.ac.kr',
  passwordLabel: '비밀번호',
  passwordPlaceholder: '비밀번호를 입력해주세요',
  keepSignedIn: '로그인 유지(최대 7일)',
  keepSignedInHint: '개인 기기에서만 권장해요',
  submit: '로그인',
  // Read by a screen reader while the request runs and after it succeeds.
  submitting: '로그인 중이에요.',
  redirecting: '로그인했어요. 이동하고 있어요.',
  // The locked button carries the time left (C-Q23): '계정 잠금 중 · 남은 시간 4:32'.
  lockedSubmit: '계정 잠금 중',
  remaining: '남은 시간',
  invalidCredentials: '이메일 또는 비밀번호를 확인해 주세요.',
  locked: '반복된 로그인 실패로 계정이 잠겼어요.',
  throttled: '로그인 요청이 반복되어 로그인이 제한됐어요.',
  // Password hashing over capacity (503, AU-R120): the API's sentence, with the time to try again.
  capacity: '비밀번호 처리가 잠시 지연되고 있어요.',
  retryAfter: (time: string) => `${time} 뒤에 다시 시도해 주세요.`,
  // The sentence every auth flow shows for a request that did not reach the server (the old flows keep a
  // copy in src/auth/components/feedback until they move here).
  network: '네트워크를 확인한 뒤 다시 시도해 주세요.',
  server: '로그인에 실패했어요. 잠시 후 다시 시도해 주세요.',
  // One caution line, no retry: the form under it works either way (C-Q45·C-Q49, VL-14).
  sessionUnavailable: '로그인 상태를 확인하지 못했어요.',
  passwordResetComplete: {
    title: '비밀번호가 변경됐어요',
    description: '새 비밀번호로 다시 로그인해 주세요.',
  },
  findPassword: '비밀번호 찾기',
  noAccount: '아직 계정이 없으신가요?',
  // The one name of the signup action across screens (fe.ds.copy-style, D-AS9).
  signup: '학교 이메일로 시작하기',
} as const;
