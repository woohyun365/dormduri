import type { BackofficeReportDetailResponse } from '@repo/shared/backoffice';
import type { Meaning } from '@/ui/status';

// Names of the report screens' codes.

type Report = BackofficeReportDetailResponse['report'];
type ReportedText = BackofficeReportDetailResponse['reportedTexts'][number];

export const TARGET_LABELS: Record<Report['targetType'], string> = {
  PROFILE: '프로필',
  MATCH_REQUEST: '매칭 요청',
  CHAT_THREAD: '대화',
  CHAT_MESSAGE: '대화 메시지',
  SUPPORT_TICKET: '문의',
};

export const REPORT_STATUS: Record<Report['status'], { label: string; meaning: Meaning }> = {
  SUBMITTED: { label: '검토 전', meaning: 'info' },
  IN_REVIEW: { label: '검토 중', meaning: 'pending' },
  RESOLVED: { label: '처리 완료', meaning: 'success' },
};

export const RISK_MEANING: Record<Report['riskTier'], Meaning> = {
  HIGH: 'danger',
  MEDIUM: 'warning',
  LOW: 'pending',
};

export const RESOLUTION_LABELS: Record<NonNullable<Report['resolution']>, string> = {
  ACTION_TAKEN: '위반을 확인하고 조치',
  NO_ACTION: '추가 조치 없음',
  DISMISSED: '신고 반려',
};

export const TEXT_KIND_LABELS: Record<ReportedText['kind'], string> = {
  SEASON_PROFILE_INTRO: '시즌 소개',
  MATCH_REQUEST_NOTE: '매칭 요청 메모',
  CHAT_MESSAGE: '메시지',
};

export const AUTHOR_LABELS: Record<ReportedText['author'], string> = {
  REPORTED_MEMBER: '신고받은 회원',
  REPORTER: '신고한 회원',
};

/** What stands in for a text that is not shown. A moved text may have had nothing in it, so the words do not claim one. */
export const MISSING_TEXT: Record<Exclude<ReportedText['state'], 'SHOWN' | 'HIDDEN'>, string> = {
  RETAINED:
    '회원이 탈퇴해 이 자리의 기록은 제한 보관소로 옮겼습니다. 보려면 보존 정보의 열람 요청이 필요합니다.',
  DELETED: '지워져 볼 수 없습니다.',
  EMPTY: '쓴 글이 없습니다.',
};
