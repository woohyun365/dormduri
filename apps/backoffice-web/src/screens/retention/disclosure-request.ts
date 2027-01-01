import {
  RETENTION_DISCLOSURE_WINDOW_HOURS,
  type RetainedVaultObjectTarget,
  type RetentionRequest,
  type RetentionRequestCreate,
} from '@repo/shared/backoffice';
import { errorMessage } from '@/ui/error-messages';
import { RETAINED_IDENTITY_ITEM_LABELS, RETAINED_VAULT_TARGET_LABELS } from '@/ui/labels';
import type { Meaning } from '@/ui/status';

/** A request to open retained data; the hold requests have screens of their own. */
export type DisclosureRequest = RetentionRequest & {
  readonly content: Extract<RetentionRequestCreate, { kind: 'RETENTION_DISCLOSURE' }>;
};

export function isDisclosureRequest(request: RetentionRequest): request is DisclosureRequest {
  return request.content.kind === 'RETENTION_DISCLOSURE';
}

/** Where a request stands: its stored status, with an approved one split by whether it was opened or can still be. */
export type DisclosureStage =
  'pending' | 'ready' | 'opened' | 'lapsed' | 'rejected' | 'cancelled' | 'expired';

export const DISCLOSURE_STAGE_LABELS: Record<DisclosureStage, string> = {
  pending: '대기',
  ready: '승인(열기 전)',
  opened: '열람함',
  lapsed: '열람 기한 지남',
  rejected: '거절',
  cancelled: '취소',
  expired: '만료',
};

export const DISCLOSURE_STAGE_MEANING: Record<DisclosureStage, Meaning> = {
  pending: 'pending',
  ready: 'info',
  opened: 'success',
  lapsed: 'warning',
  rejected: 'danger',
  cancelled: 'pending',
  expired: 'warning',
};

/** Until when an approved request can be opened, once (OA-R11). */
export function openDeadline(request: RetentionRequest): string | null {
  if (request.status !== 'APPROVED' || !request.closedAt) return null;
  return new Date(
    Date.parse(request.closedAt) + RETENTION_DISCLOSURE_WINDOW_HOURS * 60 * 60 * 1000,
  ).toISOString();
}

/** The stage as of `now`, the server's time when it drew the page. The API decides again when the request is opened. */
export function disclosureStage(request: RetentionRequest, now: string): DisclosureStage {
  switch (request.status) {
    case 'PENDING':
      return 'pending';
    case 'REJECTED':
      return 'rejected';
    case 'CANCELLED':
      return 'cancelled';
    case 'EXPIRED':
      return 'expired';
    case 'APPROVED': {
      if (request.consumedAt) return 'opened';
      const deadline = openDeadline(request);
      return deadline && Date.parse(deadline) <= Date.parse(now) ? 'lapsed' : 'ready';
    }
  }
}

/** `채팅 메시지 12건, 매칭 기록 1건`, or only the number of targets when the kinds are not known any more. */
export function targetSummary(request: DisclosureRequest): string {
  const { target } = request.content;
  if (target.type === 'RETAINED_IDENTITY') return `식별 정보 ${target.ids.length}건`;
  if (!request.vaultObjectCounts.length) return `보관 기록 ${target.ids.length}건`;
  return countSummary(request.vaultObjectCounts);
}

export function countSummary(
  counts: readonly { readonly target: RetainedVaultObjectTarget; readonly count: number }[],
): string {
  return counts
    .map(({ target, count }) => `${RETAINED_VAULT_TARGET_LABELS[target]} ${count}건`)
    .join(', ');
}

export function itemSummary(request: DisclosureRequest): string {
  const items = request.content.identityItems;
  if (!items) return '보관 기록 전체';
  return items.map((item) => RETAINED_IDENTITY_ITEM_LABELS[item]).join(', ');
}

/**
 * What a `conflict` on a decision or a cancel means, from the request read again after it: the API closes a request past
 * its decision time first and then answers with the code it gives for any closed request.
 */
export function decisionFailureWords(status: RetentionRequest['status']): string {
  return status === 'EXPIRED'
    ? '결정 기한이 지나 만료된 요청입니다. 진행하려면 새로 요청해야 합니다.'
    : errorMessage('conflict');
}

/** Failures after which the approval may or may not be spent: the screen reads the request again before it says which. */
const UNSURE_OPEN_FAILURES = [
  'conflict',
  'internal_error',
  'upstream_unavailable',
  'upstream_invalid',
  'network_error',
] as const;
export type UnsureOpenFailure = (typeof UNSURE_OPEN_FAILURES)[number];

export function isUnsureOpenFailure(code: string): code is UnsureOpenFailure {
  return (UNSURE_OPEN_FAILURES as readonly string[]).includes(code);
}

/** An ended session opens nothing here, even after a new login in another window: the result would not stay up. */
export const OPEN_AFTER_END =
  '접속이 끝나 지금은 열 수 없습니다. 다시 로그인한 뒤 여세요. 다른 창에서 이미 로그인했으면 이 화면을 새로고침하세요.';

/** What a failed opening means, from the request read again after it: the API's code alone cannot tell the cases apart. */
export function openFailureWords(code: UnsureOpenFailure, stage: DisclosureStage): string {
  switch (stage) {
    case 'opened':
      return code === 'conflict'
        ? '이미 연 요청입니다. 다시 보려면 새로 요청하세요.'
        : '열지 못했습니다. 이 승인은 다시 쓸 수 없으니 새로 요청하세요.';
    case 'lapsed':
      return `승인 뒤 ${RETENTION_DISCLOSURE_WINDOW_HOURS}시간이 지나 열 수 없습니다. 새로 요청하세요.`;
    case 'pending':
      return '아직 승인되지 않은 요청입니다.';
    case 'ready':
      return '열지 못했습니다. 승인은 그대로이니 잠시 뒤 다시 여세요.';
    default:
      return errorMessage('conflict');
  }
}
