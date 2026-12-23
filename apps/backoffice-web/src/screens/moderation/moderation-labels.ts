import type {
  ModerationTerm,
  ModerationTermWriteReason,
  NicknameReviewStatus,
} from '@repo/shared/backoffice';
import type { Meaning } from '@/ui/status';

// Names of the word list's and the nickname review's codes.
export const TERM_CATEGORY_LABELS: Record<ModerationTerm['category'], string> = {
  BLOCKED_TEXT: '금칙어',
  RESERVED_NICKNAME: '예약 닉네임',
};
export const TERM_MATCH_LABELS: Record<ModerationTerm['matchMode'], string> = {
  EXACT: '전체가 같음',
  INCLUDES: '들어 있음',
  PREFIX: '앞부분이 같음',
};
export const TERM_SURFACE_LABELS: Record<ModerationTerm['surface'], string> = {
  ALL: '모든 글',
  NICKNAME: '닉네임',
  INTRO: '소개글',
};
export const TERM_SOURCE_LABELS: Record<ModerationTerm['source'], string> = {
  REFERENCE: '기본 사전',
  OPERATIONS: '운영자 추가',
};
export const TERM_REASON_LABELS: Record<ModerationTermWriteReason, string> = {
  REVIEW_FINDING: '신고·검토에서 찾음',
  POLICY_UPDATE: '정책 바뀜',
  FALSE_POSITIVE: '잘못 막음',
};
export const REVIEW_STATUS: Record<NicknameReviewStatus, { label: string; meaning: Meaning }> = {
  OPEN: { label: '검토 필요', meaning: 'info' },
  DISMISSED: { label: '문제 없음', meaning: 'success' },
  ENFORCED: { label: '조치함', meaning: 'warning' },
  CLEARED: { label: '저절로 풀림', meaning: 'pending' },
};
