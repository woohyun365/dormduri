import { loadCopy } from '../../ui/model/loadCopy';
import { requestCopy } from '../../ui/model/requestCopy';

// The words of the reconsent screen (src/screens/auth/README.md). The title, the line under it and the ways out are the
// drawn sentences as they are (Owner 2026-12-09); the reason under the off button counts the documents the member owes,
// which the drawing showed for two. A changed document says what the signup's consent step says (LB-R11).

const counted = ['', '', '두', '세'] as const;

export const reconsentCopy = {
  title: '바뀐 약관을 확인해 주세요',
  description: '계속 이용하려면 다시 동의해 주세요.',
  appliesFrom: (date: string) => `${date}부터 적용`,
  view: '내용 보기',
  agree: (name: string) => `${name}에 동의합니다`,
  submit: '동의하고 계속',
  submitting: '처리하고 있어요.',
  leaving: '동의했어요. 이동하고 있어요.',
  submitReason: (count: number) =>
    count > 1
      ? `${counted[count] ?? '모든'} 문서에 모두 동의하면 계속할 수 있어요.`
      : '문서에 동의하면 계속할 수 있어요.',
  logout: '로그아웃',
  loggingOut: '로그아웃하고 있어요.',
  logoutFailed: '잠시 후 다시 로그아웃해 주세요.',
  withdraw: '탈퇴하기',
  loading: { title: '동의할 문서를 불러오고 있어요.' },
  loaded: '동의할 문서를 불러왔어요.',
  slow: loadCopy('동의할 문서를').slow,
  loadFailed: {
    title: '동의할 문서를 불러오지 못했어요',
    detail: '잠시 후 다시 불러와 주세요.',
    retry: '다시 불러오기',
  },
  stale: {
    title: '동의 내용이 변경됐어요',
    detail: '최신 내용을 확인하고 다시 동의해 주세요.',
  },
} as const;

// A consent that did not reach the service or that it refused as a whole: the checks stay and the button is for
// another try. The service sets no capacity wait on a consent; a limit's time is on the button.
export const reconsentResultCopy = {
  network: { title: '동의를 기록하지 못했어요', detail: requestCopy.network },
  server: { title: '동의를 기록하지 못했어요', detail: requestCopy.retryLater },
  capacity: { title: '동의를 기록하지 못했어요', detail: requestCopy.retryLater },
  throttled: { title: '요청이 반복되어 잠시 제한됐어요.', detail: null },
} as const;
