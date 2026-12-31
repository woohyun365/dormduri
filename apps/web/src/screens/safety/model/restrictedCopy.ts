import { REGISTRATION_BLOCK_MAX_YEARS } from '@repo/safety-contract';
import { APPEAL_DUE_DAYS, PRIVACY_REQUEST_DUE_DAYS } from '@repo/shared/support';
import { loadCopy } from '../../ui/model/loadCopy';
import { serviceInquiryAddress } from '../../ui/model/serviceNotices';
import { withdrawalNotices } from '../../ui/model/withdrawalNotices';
import { appealCopy, measureDetailCopy } from './safetyCopy';

const load = loadCopy('조치 내용을');

// The restricted member's page (/restricted): what the measure is, why, until when, the one appeal and the ways that
// stay open. Nothing of the reporter, the report, the severity or the operator's note (incident-enforcement.md).
export const restrictedCopy = {
  // The title until the session says which restriction it is.
  loadingTitle: '정지 안내',
  titles: {
    SUSPENSION: '계정 이용이 정지되었습니다',
    PERMANENT_BAN: '영구 이용 정지된 계정입니다',
  },
  badge: { suspended: '정지 중', banned: '영구 정지' },
  content: '조치 내용',
  reason: measureDetailCopy.reason,
  scope: '범위',
  start: '시작일',
  end: '종료일',
  basis: '근거',
  /** In the place of the last day of a restriction without one (Owner 2026-12-31). */
  noEnd: { SUSPENSION: '미정 (운영팀 검토 후 안내)', PERMANENT_BAN: '해당 없음' },
  others: '함께 진행 중인 조치',
  // Where the appeal written stands; the row itself is appealCopy's (safetyCopy.ts).
  appeal: {
    once: appealCopy.once,
    reviewing: `${APPEAL_DUE_DAYS}일 안에 결과를 알려 드립니다.`,
    asked: '운영팀이 추가 확인을 요청했습니다. 이의 신청에서 답변해 주세요.',
    reviewed: '검토를 마쳤습니다. 결과는 이의 신청에서 확인해 주세요.',
    reviewingBadge: '검토 중',
    askedBadge: '답변 필요',
    reviewedBadge: '검토 마침',
  },
  ways: {
    title: '지금 할 수 있는 일',
    inquiries: '내 문의',
    privacy: '개인정보 요청',
    withdraw: '탈퇴 요청',
    notices: '공지',
    faq: '자주 묻는 질문',
  },
  load,
  // The service has no measure for the restriction, which only a broken record leaves: reading again may not help, so the
  // words lead on to the operators.
  unknown: {
    ...load,
    failed: {
      ...load.failed,
      detail: `잠시 후 다시 시도해 주세요. 계속 보이지 않으면 문의 메일(${serviceInquiryAddress})로 알려 주세요.`,
    },
  },
} as const;

export const withdrawalCopy = {
  title: '탈퇴 요청',
  // What each line is about, and what happens to it (Owner 2026-12-30), the same for a suspended and a banned member
  // (Owner 2026-12-31).
  factNames: {
    review: '처리 기한',
    identity: withdrawalNotices.identityName,
    chats: withdrawalNotices.chatsName,
    records: '제재 기록·이의 신청',
    signUpAgain: '다시 가입',
    rejoin: withdrawalNotices.rejoinName,
  },
  facts: {
    review: `운영팀이 확인하고 ${PRIVACY_REQUEST_DUE_DAYS}일 안에 처리합니다. 바로 처리할 수 없으면 처리 예정일을 알려 드립니다.`,
    identity: withdrawalNotices.identity,
    chats: withdrawalNotices.chats,
    records: '처리방침이 정한 기간 동안 따로 보관합니다.',
    signUpAgain: `제한 기간(탈퇴 후 최대 ${REGISTRATION_BLOCK_MAX_YEARS}년) 동안 같은 학교 이메일로 가입할 수 없습니다.`,
    rejoin: withdrawalNotices.rejoin,
  },
  agree: withdrawalNotices.agree,
  // Why the button is off, told to a screen reader alone.
  agreeReason: '위 내용을 확인하고 체크하면 보낼 수 있어요.',
  submit: '탈퇴 요청 보내기',
  submitting: '보내는 중',
  // What the request says in the inquiry it makes; the operators and the member both read it there.
  inquiry: {
    subject: '탈퇴 요청',
    body: '계정 탈퇴를 요청합니다. 탈퇴 전 안내를 모두 확인했습니다.',
  },
  failed: {
    title: '탈퇴 요청을 보내지 못했어요',
    detail: '잠시 후 다시 보내 주세요.',
  },
  network: {
    title: '탈퇴 요청을 보내지 못했어요',
    detail: '네트워크를 확인한 뒤 다시 보내 주세요.',
  },
  limited: {
    title: '지금은 요청을 더 보낼 수 없어요',
    detail: (when: string) => `${when}부터 다시 보낼 수 있어요.`,
  },
} as const;
