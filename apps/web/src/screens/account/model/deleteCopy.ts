import { requestCopy } from '../../ui/model/requestCopy';

// The words of leaving the service (src/screens/account/README.md). What happens afterwards is said as what the
// service does (Owner 2026-12-09); a member in a season is told why they cannot leave now and when they can
// (Owner 2026-12-09). Withdrawing from the season is not open to every such member (not after the matching, not
// with a confirmed roommate: docs/policies/season-participation.md), so the box asks them to check it first and
// otherwise to leave after the season (Owner 2026-12-13). The words after leaving are the screen's own.
export const deleteCopy = {
  title: '탈퇴하기',
  description: '탈퇴하기 전에 아래 내용을 확인해 주세요.',
  factsTitle: '탈퇴하면 돔두리는 이렇게 처리해요',
  facts: {
    identity: '닉네임·프로필·생활 패턴을 바로 알아볼 수 없게 처리해요. 되돌릴 수 없어요.',
    chats: "주고받은 채팅은 지우지 않고, 상대에게는 '탈퇴한 사용자'로 보여 줘요.",
    records: '신고·분쟁처럼 법령과 처리방침이 정한 사유가 있으면 필요한 기록을 따로 보관해요.',
  },
  seasonBlocked: {
    title: '시즌 참여 중에는 탈퇴할 수 없어요.',
    detail:
      '시즌 참여를 철회할 수 있는지 먼저 확인하고, 철회할 수 없으면 시즌이 끝난 뒤 탈퇴해 주세요.',
  },
  // An operator's check account (Owner 2026-12-16): the service refuses its deletion (403).
  synthetic: {
    title: '이 계정은 탈퇴할 수 없어요',
    detail: '운영 점검용 계정은 운영자가 관리해요.',
  },
  passwordLabel: '비밀번호',
  passwordHint: '본인 확인을 위해 비밀번호를 다시 입력해 주세요.',
  passwordEmpty: '비밀번호를 입력해주세요.',
  wrongPassword: '비밀번호가 일치하지 않습니다.',
  submit: '탈퇴하기',
  submitting: '탈퇴를 처리하고 있어요.',
  // After leaving, what the service did (every device's login ended) and what stays open (the same school email
  // signs up again), under the thanks, one line each.
  done: {
    title: '탈퇴했어요',
    description: '그동안 돔두리를 이용해 주셔서 고마워요.',
    facts: ['모든 기기에서 로그아웃했어요.', '같은 학교 이메일로 다시 가입할 수 있어요.'],
    home: '홈으로',
  },
} as const;

export const deleteResultCopy = {
  network: { title: '탈퇴하지 못했어요', detail: requestCopy.network },
  server: { title: '탈퇴하지 못했어요', detail: requestCopy.retryLater },
  capacity: { title: '탈퇴가 잠시 지연되고 있어요.', detail: requestCopy.retryLater },
  throttled: { title: '탈퇴 요청이 반복되어 잠시 제한됐어요.', detail: null },
} as const;
