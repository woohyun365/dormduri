import type { AccountDeletionReason } from '@repo/account-contract';
import { requestCopy } from '../../ui/model/requestCopy';
import { withdrawalNotices } from '../../ui/model/withdrawalNotices';

// The words of leaving the service (src/screens/account/README.md). What happens afterwards is said as what the
// service does (Owner 2026-12-09); a member in a season is told why they cannot leave now and when they can
// (Owner 2026-12-09). Withdrawing from the season is not open to every such member (not after the matching, not
// with a confirmed roommate: docs/policies/season-participation.md), so the words ask them to check it first and
// otherwise to leave after the season (Owner 2026-12-13). The words after leaving are the screen's own.
export const deleteCopy = {
  title: '탈퇴하기',
  factsTitle: '탈퇴하면 다음과 같이 처리합니다',
  // What each line is about, and what the service does with it.
  factNames: {
    identity: withdrawalNotices.identityName,
    chats: withdrawalNotices.chatsName,
    records: '신고·분쟁 기록',
    rejoin: withdrawalNotices.rejoinName,
  },
  facts: {
    identity: withdrawalNotices.identity,
    chats: withdrawalNotices.chats,
    records: '법령과 처리방침이 정한 사유가 있으면 따로 보관합니다.',
    rejoin: withdrawalNotices.rejoin,
  },
  seasonBlocked: {
    title: '시즌 참여 중에는 탈퇴할 수 없어요',
    detail:
      '시즌 참여를 철회할 수 있는지 먼저 확인하고, 철회할 수 없으면 시즌이 끝난 뒤 탈퇴해 주세요.',
  },
  // An operator's check account (Owner 2026-12-16): the service refuses its deletion (403).
  synthetic: {
    title: '이 계정은 탈퇴할 수 없어요',
    detail: '운영 점검용 계정은 운영자가 관리해요.',
  },
  agree: withdrawalNotices.agree,
  // Why the button is off, told to a screen reader alone.
  agreeReason: '위 내용을 확인하고 체크하면 탈퇴할 수 있어요.',
  passwordLabel: '비밀번호',
  passwordEmpty: '비밀번호를 입력해 주세요.',
  wrongPassword: '비밀번호가 일치하지 않아요.',
  submit: '탈퇴하기',
  // The question before leaving (Owner 2026-12-26), short: the facts are on the page under it.
  confirm: {
    title: '탈퇴하시겠습니까?',
    detail: '계정이 즉시 탈퇴되며 철회가 불가능합니다.',
    cancel: '취소',
    submit: '탈퇴하기',
  },
  // Why the member leaves (Owner 2026-12-27), one of eight or none, asked with the question. The service only counts it.
  reason: {
    label: '탈퇴하는 이유(선택)',
    clearHint: '고른 이유를 다시 누르면 해제돼요.',
    options: {
      NO_LONGER_NEEDED: '더 이상 필요하지 않아요',
      RARELY_USED: '자주 쓰지 않아요',
      NO_SUITABLE_MEMBER: '마음에 맞는 회원이 없어요',
      HARD_TO_USE: '사용하기 불편해요',
      FREQUENT_ERRORS: '오류가 자주 생겨요',
      UNCOMFORTABLE_WITH_MEMBER: '다른 회원 때문에 불편했어요',
      PRIVACY_CONCERN: '개인정보가 걱정돼요',
      OTHER: '그 밖의 이유',
    } satisfies Record<AccountDeletionReason, string>,
  },
  // What the member may write with the last reason, while the service takes it (Owner 2026-12-31).
  note: {
    label: '아쉬웠던 점(선택)',
    placeholder: '어떤 점이 아쉬웠는지 알려 주세요',
    hint: '이름이나 연락처는 쓰지 말아 주세요.',
  },
  submitting: '탈퇴를 처리하고 있어요.',
  // After leaving, what the service did (every device's login ended) and what stays open (the same school email
  // signs up again), under the thanks, one line each.
  done: {
    title: '탈퇴가 완료되었습니다',
    description: '그동안 돔두리를 이용해 주셔서 감사합니다.',
    facts: ['모든 기기에서 로그아웃했습니다.', '같은 학교 이메일로 다시 가입할 수 있습니다.'],
    home: '홈으로',
  },
} as const;

export const deleteResultCopy = {
  network: { title: '탈퇴하지 못했어요', detail: requestCopy.network },
  server: { title: '탈퇴하지 못했어요', detail: requestCopy.retryLater },
  capacity: { title: '탈퇴가 잠시 지연되고 있어요', detail: requestCopy.retryLater },
  throttled: { title: '탈퇴 요청이 반복되어 잠시 제한됐어요', detail: null },
} as const;
