import {
  RETENTION_HOLD_MAX_YEARS,
  type RetentionHold,
  type RetentionRequest,
  type RetentionRequestCreate,
} from '@repo/shared/backoffice';
import { RETENTION_HOLD_REASON_LABELS, RETENTION_LEGAL_HOLD_LABELS } from '@/ui/labels';
import type { Meaning } from '@/ui/status';
import { countSummary } from './disclosure-request';

type HoldContent = Extract<
  RetentionRequestCreate,
  { kind: 'RETENTION_HOLD' | 'RETENTION_HOLD_RELEASE' }
>;
/** A request to place, continue or release a hold. */
export type HoldRequest = RetentionRequest & { readonly content: HoldContent };

export function isHoldRequest(request: RetentionRequest): request is HoldRequest {
  return request.content.kind !== 'RETENTION_DISCLOSURE';
}

export type HoldRequestStage =
  'pending' | 'waiting' | 'done' | 'gone' | 'rejected' | 'cancelled' | 'expired';

export const HOLD_STAGE_LABELS: Record<HoldRequestStage, string> = {
  pending: '승인 대기',
  waiting: '실행 대기',
  done: '반영됨',
  gone: '대상 없음',
  rejected: '거절',
  cancelled: '취소',
  expired: '만료',
};

export const HOLD_STAGE_MEANING: Record<HoldRequestStage, Meaning> = {
  pending: 'pending',
  waiting: 'warning',
  done: 'success',
  gone: 'danger',
  rejected: 'danger',
  cancelled: 'pending',
  expired: 'warning',
};

export function holdRequestStage(
  request: Pick<RetentionRequest, 'kind' | 'status' | 'consumedAt' | 'appliedTargetCount'>,
): HoldRequestStage {
  switch (request.status) {
    case 'PENDING':
      return 'pending';
    case 'APPROVED':
      if (!request.consumedAt) return 'waiting';
      // Carried out, but disposal had already taken every target: nothing is kept. A release has nothing to keep.
      return request.kind === 'RETENTION_HOLD' && request.appliedTargetCount === 0
        ? 'gone'
        : 'done';
    case 'REJECTED':
      return 'rejected';
    case 'CANCELLED':
      return 'cancelled';
    case 'EXPIRED':
      return 'expired';
  }
}

/** What the request does: `보존 걸기`, `계속 보존` or `보존 풀기`. */
export function holdRequestName({ content }: HoldRequest): string {
  if (content.kind === 'RETENTION_HOLD_RELEASE') return '보존 풀기';
  return content.retentionCaseId ? '계속 보존' : '보존 걸기';
}

/** `법적 보존(수사기관 요청)`, or the reason alone. */
export function holdReasonText({
  reason,
  legalHoldReason,
}: {
  readonly reason: RetentionHold['reason'];
  readonly legalHoldReason?: RetentionHold['legalHoldReason'] | undefined;
}): string {
  const label = RETENTION_HOLD_REASON_LABELS[reason];
  return legalHoldReason ? `${label}(${RETENTION_LEGAL_HOLD_LABELS[legalHoldReason]})` : label;
}

/** `식별 정보 1건, 보관 기록 14건`. */
export function holdTargetText(hold: RetentionHold): string {
  const objects = hold.vaultObjectCounts.reduce((sum, { count }) => sum + count, 0);
  return [
    hold.identityCount ? `식별 정보 ${hold.identityCount}건` : null,
    objects ? `보관 기록 ${objects}건` : null,
  ]
    .filter(Boolean)
    .join(', ');
}

export function requestTargetText(request: HoldRequest): string {
  const { content } = request;
  if (content.kind === 'RETENTION_HOLD_RELEASE') return '이 보존에 담긴 정보 전부';
  if (content.target.type === 'RETAINED_VAULT_OBJECT') {
    return request.vaultObjectCounts.length
      ? countSummary(request.vaultObjectCounts)
      : `보관 기록 ${content.target.ids.length}건`;
  }
  return `식별 정보 ${content.target.ids.length}건과 그 회원의 보관 기록 전부`;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const KST_DAY = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' });

/** The days a hold with an end can end on: from tomorrow to the last whole day within RETENTION_HOLD_MAX_YEARS of `now` (KST). */
export function holdUntilDays(now: string): { readonly min: string; readonly max: string } {
  const end = new Date(now);
  end.setUTCFullYear(end.getUTCFullYear() + RETENTION_HOLD_MAX_YEARS);
  return {
    min: KST_DAY.format(new Date(Date.parse(now) + DAY_MS)),
    max: KST_DAY.format(new Date(end.getTime() - DAY_MS)),
  };
}

/** The end of a chosen day in Korea. */
export function endOfDay(day: string): string {
  return `${day}T23:59:59+09:00`;
}
