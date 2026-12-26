import { loadCopy } from '../../ui/model/loadCopy';
import { requestCopy } from '../../ui/model/requestCopy';

// The words of the device list (src/screens/account/README.md). The drawn sentences stay as they are; a device
// that was already gone says what the service says of it. Ending every other device at once has the drawn button's
// words; its question and result say how many devices, and a failure reads as one device's.
export const devicesCopy = {
  title: '로그인한 기기',
  description: '모르는 기기가 있으면 비밀번호를 바꿔 주세요.',
  listName: '로그인한 기기 목록',
  current: '이 기기',
  kind: { WEB: '웹', MOBILE: '앱' },
  lastUsed: (when: string) => `마지막 사용 ${when}`,
  logout: '로그아웃',
  confirmTitle: '선택한 기기에서 로그아웃할까요?',
  confirmBody: (device: string) => `${device}에서는 다음에 다시 로그인해야 해요.`,
  cancel: '취소',
  loggingOut: (device: string) => `${device}에서 로그아웃하고 있어요.`,
  loggedOut: (device: string) => `${device}에서 로그아웃했어요.`,
  gone: '이미 끝났거나 없는 기기 로그인이에요.',
  logoutOthers: '다른 기기 모두 로그아웃',
  othersConfirmTitle: '다른 기기에서 모두 로그아웃할까요?',
  othersConfirmBody: (count: number) => `다른 기기 ${count}대에서는 다음에 다시 로그인해야 해요.`,
  othersConfirm: '모두 로그아웃',
  loggingOutOthers: '다른 기기에서 로그아웃하고 있어요.',
  loggedOutOthers: (count: number) => `다른 기기 ${count}대에서 로그아웃했어요.`,
  noOthers: '로그아웃할 다른 기기가 없었어요.',
  logoutFailed: { title: '기기에서 로그아웃하지 못했어요', detail: requestCopy.retryLater },
  logoutNetwork: { title: '기기에서 로그아웃하지 못했어요', detail: requestCopy.network },
  loading: { title: '로그인한 기기를 불러오고 있어요.' },
  loaded: '로그인한 기기를 불러왔어요.',
  slow: loadCopy('로그인한 기기를').slow,
  loadFailed: {
    title: '로그인한 기기를 불러오지 못했어요',
    detail: '잠시 후 다시 불러와 주세요.',
    retry: '다시 불러오기',
  },
} as const;
