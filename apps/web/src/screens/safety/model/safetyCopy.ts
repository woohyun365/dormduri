import type {
  EnforcementActionType,
  EnforcementPolicyBasis,
  EnforcementReasonCategory,
  EnforcementScope,
  ReportMemberStatus,
  ReportReason,
} from '@repo/safety-contract';
import { loadCopy } from '../../ui/model/loadCopy';
import type { MeasureClosure } from './safetyRows';

// The safety pages' words: the record of reports and measures (/account/records) and the block list
// (/account/blocks). The record answers "what did I report and what came of it" and "why was I limited"; the block
// list is managed again and again (Owner OUX-Q6). The block effects follow docs/policies/matching-lifecycle.md (사용자
// 차단): both lists drop each other, match requests stop, the other side is not told, unblocking is always possible.
export const recordsCopy = {
  title: '신고·제재 기록',
  /** For a screen reader. */
  description: '조치에 동의하지 않으면 이의를 신청할 수 있습니다.',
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
  results: {
    ACTION_TAKEN: {
      title: '정책 위반을 확인하고 조치했습니다',
      detail: '상대에게 내린 조치의 종류와 기간은 알려 드리지 않습니다.',
    },
    NO_ACTION: {
      title: '검토했지만 추가 조치는 하지 않았습니다',
      detail:
        '신고한 내용만으로는 정책 위반을 확인하지 못했습니다. 다시 같은 일이 생기면 새로 신고해 주세요.',
    },
  },
  sent: '내가 보낸 신고',
  target: '신고한 것',
  reason: '이유',
  detail: '내용',
  noDetail: '남긴 설명이 없어요',
  block: '함께 한 차단',
  blocks: { done: '차단했어요', failed: '차단하지 못했어요' },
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
  /** When a measure in force ends. */
  ends: (when: string) => `${when}에 풀립니다`,
  reason: '사유',
  scope: '범위',
  period: '기간',
  basis: '근거',
  closure: '운영팀 처리',
  closures: {
    REVOKED: '운영팀이 이 조치를 취소했습니다.',
    REPLACED: '운영팀이 이 조치를 다른 조치로 변경했습니다. 새 조치는 기록에서 볼 수 있습니다.',
    RESTORED: '운영팀이 조치를 취소하고 가린 글을 다시 공개했습니다.',
  },
  missing: {
    title: '조치를 찾을 수 없어요',
    detail: '기록이 정리됐거나 주소가 바뀌었을 수 있어요.',
    action: '신고·제재 기록으로',
  },
  load: loadCopy('조치를'),
} as const;

// The appeal part of a report's, a measure's and the restricted member's page: the appeal written (an inquiry of the
// appeal kind, opened from here) or the way to write one. The review answers within seven days, and a measure takes one
// appeal at most, a report's result has no such limit (docs/policies/incident-enforcement.md 이의 신청, IE-R9).
export const appealCopy = {
  title: '이의 신청',
  write: '이의 신청하기',
  answered: '7일 안에 결과 안내',
  once: '한 번만 신청 가능 · 7일 안에 결과 안내',
  written: '보낸 이의 신청',
  sent: (when: string) => `${when} 보냄`,
  follow: '답변과 진행 상황은 문의에서 볼 수 있어요.',
} as const;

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

const scopeLabels: Record<EnforcementScope, string> = {
  NOTICE_ONLY: '안내만 하며 이용 제한은 없습니다',
  RECORD_ONLY: '기록만 남으며 이용 제한은 없습니다',
  SEASON_MATCHING: '룸메 찾기·매칭',
  SERVICE: '서비스 전체',
  SEASON_PROFILE_INTRO: '소개',
  MATCH_REQUEST_NOTE: '매칭 요청 메시지',
  NICKNAME: '닉네임',
};

const seasonScopes: ReadonlySet<EnforcementScope> = new Set([
  'SEASON_MATCHING',
  'SEASON_PROFILE_INTRO',
  'MATCH_REQUEST_NOTE',
]);

/** What a measure limits, after the name of its season when it limits a season's part. */
export const measureScope = (scope: EnforcementScope, season: string | null): string =>
  season && seasonScopes.has(scope) ? `${season} ${scopeLabels[scope]}` : scopeLabels[scope];

/** The ground of a measure, in nouns (Owner 2026-12-31). */
export const measureBasisLabels: Record<EnforcementPolicyBasis, string> = {
  PROFILE_MISMATCH_REPORTED: '실제와 다르다는 의견이 접수된 프로필',
  SERVICE_RULE_VIOLATION: '서비스 이용 기준 위반',
  VIOLATING_CONTENT: '위반이 확인된 콘텐츠 또는 프로필',
  SERIOUS_OR_REPEATED_VIOLATION: '서비스 이용 기준의 중대한 위반 또는 반복 위반',
  REPORTED_CONTENT_UNDER_REVIEW: '신고된 글의 검토 중 임시 가림',
  NICKNAME_RULE_VIOLATION: '서비스 이용 기준을 위반한 닉네임',
};

export const blocksCopy = {
  title: '차단 관리',
  description: '차단한 회원과는 서로 보이지 않아요.',
  listName: '차단한 회원',
  unblock: '차단 해제',
  unknown: '더 이상 볼 수 없는 회원',
  /** Heard after a row's day. */
  blocked: '차단',
  reason: '차단 이유',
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
  confirmBody:
    '서로 목록에 다시 보여요. 지난 대화와 북마크는 돌아오지 않아요. 상대에게는 알리지 않아요.',
  cancel: '취소',
  unblocking: '해제하는 중',
  unblocked: (name: string) => `${name}님 차단을 해제했어요`,
  unblockFailed: { title: '차단을 해제하지 못했어요', detail: '잠시 후 다시 시도해 주세요.' },
  unblockNetwork: {
    title: '차단을 해제하지 못했어요',
    detail: '네트워크를 확인한 뒤 다시 시도해 주세요.',
  },
} as const;
