import type {
  EnforcementActionType,
  EnforcementReasonCategory,
  ReportMemberStatus,
  ReportReason,
  ReportTargetType,
} from '@repo/safety-contract';
import { loadCopy } from '../../ui/model/loadCopy';
import type { MeasureClosure } from './safetyRows';

// The safety pages' words: the record of reports and measures (/account/records) and the block list
// (/account/blocks). The record answers "what did I report and what came of it" and "why was I limited"; the block
// list is managed again and again (Owner OUX-Q6). The block effects follow docs/policies/matching-lifecycle.md (사용자
// 차단): both lists drop each other, match requests stop, the other side is not told, unblocking is always possible.
export const recordsCopy = {
  title: '신고·제재 기록',
  description:
    '내가 한 신고의 처리 상태와 나에게 내려진 조치를 확인해요. 조치에 동의하지 않으면 이의 신청을 남길 수 있어요.',
  activeMeasures: '진행 중인 조치',
  openReports: '처리 중인 신고',
  nothingOpen: '진행 중인 조치나 처리 중인 신고가 없어요.',
  ended: '지난 기록',
  noSeason: '시즌 밖',
  seasonCounts: (reports: number, measures: number) =>
    [reports > 0 ? `신고 ${reports}` : null, measures > 0 ? `조치 ${measures}` : null]
      .filter(Boolean)
      .join(' · '),
  seasonLoad: loadCopy('이 시즌 기록을'),
  more: '더 보기',
  loadingMore: '불러오는 중',
  moreFailed: {
    title: '다음 기록을 불러오지 못했어요',
    detail: '네트워크를 확인한 뒤 더 보기를 다시 눌러 주세요.',
  },
  load: loadCopy('기록을'),
  empty: {
    title: '아직 기록이 없어요',
    detail: '신고하거나 조치를 받으면 처리 상태와 결과를 여기서 볼 수 있어요.',
  },
  active: '진행 중',
  over: '끝남',
  closures: { REVOKED: '취소됨', REPLACED: '바뀜', RESTORED: '취소됨' },
  received: (when: string) => `${when} 접수`,
  from: (start: string) => `${start}부터`,
  period: (start: string, end: string) => `${start} ~ ${end}`,
} as const;

export const reportStageLabels: Record<ReportMemberStatus, string> = {
  RECEIVED: '접수됨',
  IN_REVIEW: '검토 중',
  RESOLVED: '처리 완료',
};

// One report's page (/account/records/reports/[id], Owner OUX-Q25): its stages, the coarse result a resolved report
// tells (docs/policies/incident-enforcement.md), what the member sent, and the appeal against the result.
export const reportDetailCopy = {
  back: '신고·제재 기록',
  name: '신고',
  stages: '처리 단계',
  stageWaiting: '아직이에요',
  stageNow: '지금 단계',
  result: '처리 결과',
  results: {
    ACTION_TAKEN: {
      title: '정책 위반을 확인하고 조치했어요',
      detail: '상대에게 내린 조치의 종류와 기간은 알려 드리지 않아요.',
    },
    NO_ACTION: {
      title: '검토했지만 추가 조치는 하지 않았어요',
      detail:
        '신고한 내용만으로는 정책 위반을 확인하지 못했어요. 다시 같은 일이 생기면 새로 신고해 주세요.',
    },
  },
  appeal: {
    hint: '처리 결과에 동의하지 않으면 이의 신청을 남길 수 있어요. 운영팀이 다시 검토하고 7일 안에 결과를 알려 드려요.',
    action: '결과에 이의 신청',
  },
  sent: '내가 보낸 신고',
  target: '신고한 것',
  reason: '사유',
  detail: '내가 쓴 설명',
  noDetail: '남긴 설명이 없어요',
  attachments: '첨부',
  attachmentCount: (count: number) => (count > 0 ? `${count}개` : '없어요'),
  block: '함께 한 차단',
  blocks: { none: '하지 않았어요', done: '차단했어요', failed: '차단하지 못했어요' },
  season: '시즌',
  missing: {
    title: '신고를 찾을 수 없어요',
    detail: '기록이 정리됐거나 주소가 바뀌었을 수 있어요.',
    action: '신고·제재 기록으로',
  },
  load: loadCopy('신고를'),
} as const;

// One measure's page (/account/records/measures/[id], Owner OUX-Q27): what it limits, why, the policy it rests on,
// and the appeal (the inquiry written, or the way to write one).
export const measureDetailCopy = {
  back: '신고·제재 기록',
  name: '조치',
  content: '조치 내용',
  reason: '사유',
  scope: '범위',
  season: '시즌',
  period: '기간',
  basis: '근거',
  closure: '운영팀 처리',
  closures: {
    REVOKED: '운영팀이 이 조치를 취소했어요.',
    REPLACED: '운영팀이 이 조치를 다른 조치로 바꿨어요. 새 조치는 기록에서 볼 수 있어요.',
    RESTORED: '운영팀이 조치를 취소하고 가린 글을 다시 보이게 했어요.',
  },
  appeal: {
    hint: '조치에 동의하지 않으면 이의 신청을 남길 수 있어요. 운영팀이 다시 검토하고 7일 안에 결과를 알려 드려요.',
    action: '이의 신청',
  },
  missing: {
    title: '조치를 찾을 수 없어요',
    detail: '기록이 정리됐거나 주소가 바뀌었을 수 있어요.',
    action: '신고·제재 기록으로',
  },
  load: loadCopy('조치를'),
} as const;

// The appeal part both pages share: the appeal written (an inquiry of the appeal kind, opened from here) or the way
// to write one. The review answers within seven days (docs/policies/incident-enforcement.md 이의 신청).
export const appealCopy = {
  title: '이의 신청',
  written: '보낸 이의 신청',
  sent: (when: string) => `${when} 보냄`,
  follow: '답변과 진행 상황은 문의에서 볼 수 있어요.',
} as const;

export const reportTargetLabels: Record<ReportTargetType, string> = {
  PROFILE: '프로필',
  MATCH_REQUEST: '매칭 요청',
  CHAT_THREAD: '대화',
  CHAT_MESSAGE: '대화 메시지',
  SUPPORT_TICKET: '문의',
};

export const reportReasonLabels: Record<ReportReason, string> = {
  SEXUAL_HARASSMENT: '성희롱·성적 불쾌감',
  THREAT: '협박·위협',
  PERSONAL_INFO_EXPOSURE: '개인정보 노출',
  GENDER_IMPERSONATION: '성별 사칭',
  FALSE_PROFILE: '허위 프로필',
  SPAM_OR_AD: '스팸·광고',
  HATE_OR_DISCRIMINATION: '혐오·차별 표현',
  OTHER: '기타',
};

// The names are the Owner's (RP8-Q3).
export const measureLabels: Record<EnforcementActionType, string> = {
  FEEDBACK: '프로필 확인 안내',
  WARNING: '경고',
  CONTENT_RESTRICTION: '룸메 찾기·매칭 제한',
  SUSPENSION: '이용 정지',
  PERMANENT_BAN: '영구 이용 정지',
  CONTENT_HIDDEN: '글 가림',
  NICKNAME_REPLACED: '닉네임 변경',
};

/** What the operators did to a measure they took back. A replaced nickname hid no text, so its line names none. */
export const closureLine = (action: EnforcementActionType, closure: MeasureClosure) =>
  measureDetailCopy.closures[
    action === 'NICKNAME_REPLACED' && closure === 'RESTORED' ? 'REVOKED' : closure
  ];

export const measureReasonLabels: Record<EnforcementReasonCategory, string> = {
  ...reportReasonLabels,
  POLICY_VIOLATION: '정책 위반',
  SAFETY_REVIEW: '운영 검토',
  ADMIN_ACTION: '운영 조치',
};

export const blocksCopy = {
  title: '차단 관리',
  description: '차단한 회원과는 서로 보이지 않아요. 언제든 해제할 수 있어요.',
  listName: '차단한 회원',
  unblock: '차단 해제',
  unknown: '더 이상 볼 수 없는 회원',
  blockedAt: (when: string) => `${when} 차단`,
  blockedOn: '차단한 날',
  reason: '차단 이유',
  noReason: '남긴 이유가 없어요',
  empty: {
    title: '차단한 회원이 없어요',
    detail: '프로필이나 대화에서 차단하면 여기에 모여요.',
  },
  load: loadCopy('차단한 회원을'),
  more: '더 보기',
  loadingMore: '불러오는 중',
  moreFailed: {
    title: '다음 차단 목록을 불러오지 못했어요',
    detail: '네트워크를 확인한 뒤 더 보기를 다시 눌러 주세요.',
  },
  confirmTitle: '차단을 해제할까요?',
  confirmBody: (name: string) =>
    `${name}님과 다시 서로 목록에 보이고 매칭 요청을 주고받을 수 있어요. 지난 대화와 북마크는 돌아오지 않고, 상대에게는 알리지 않아요.`,
  cancel: '취소',
  unblocking: '해제하는 중',
  waiting: '다른 회원의 차단을 해제하고 있어요. 끝나면 해제할 수 있어요.',
  unblocked: (name: string) => `${name}님 차단을 해제했어요.`,
  unblockFailed: { title: '차단을 해제하지 못했어요', detail: '잠시 후 다시 시도해 주세요.' },
  unblockNetwork: {
    title: '차단을 해제하지 못했어요',
    detail: '네트워크를 확인한 뒤 다시 시도해 주세요.',
  },
} as const;
/** What a report is called where it stands alone: its page's title and the line of an appeal about it. */
export const reportTitle = (targetType: ReportTargetType, targetLabel: string) =>
  `${reportTargetLabels[targetType]} · ${targetLabel} 신고`;
