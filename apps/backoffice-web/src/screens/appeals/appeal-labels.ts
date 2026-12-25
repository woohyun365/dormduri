import type { BackofficeAppealDecisionRequest, MemberMeasure } from '@repo/shared/backoffice';
import type { SupportAppealOutcome } from '@repo/shared/support';

export type AppealDecision = BackofficeAppealDecisionRequest['decision'];

/** What the appeal ended with, in the operators' words. */
export const OUTCOME_LABELS: Record<SupportAppealOutcome, string> = {
  UPHELD: '유지',
  REVOKED: '철회',
  CHANGED: '변경',
};

export const DECISION_LABELS: Record<AppealDecision, string> = {
  UPHELD: '유지',
  REVOKED: '철회(조치 취소)',
  CHANGED: '변경(다른 조치로 바꾸기)',
  ALREADY_CLOSED: '이미 처리한 조치로 끝내기',
};

/**
 * The decisions the API takes for the measure as it stands now. One an operator took back or replaced before ends the
 * appeal with that; an erased one and a deleted text can only be upheld; a hidden text has no other measure in its place.
 */
export function openDecisions(measure: MemberMeasure | null): readonly AppealDecision[] {
  switch (measure?.state) {
    case 'REVOKED':
    case 'RESTORED':
    case 'REPLACED':
      return ['ALREADY_CLOSED'];
    case 'HIDDEN':
      return ['UPHELD', 'REVOKED'];
    case 'ACTIVE':
    case 'ENDED':
      return measure.replacementSteps ? ['UPHELD', 'REVOKED', 'CHANGED'] : ['UPHELD', 'REVOKED'];
    default:
      return ['UPHELD'];
  }
}

/** What a decision does, in the words shown under the choice. */
export function decisionEffect(decision: AppealDecision, measure: MemberMeasure | null): string {
  switch (decision) {
    case 'UPHELD':
      return '조치를 그대로 둡니다.';
    case 'REVOKED':
      return measure?.record === 'CONTENT_MEASURE'
        ? '가린 글을 다시 보이게 합니다.'
        : '조치를 취소합니다. 다른 조치의 제한은 그대로입니다.';
    case 'CHANGED':
      return '지금 조치를 끝내고 새 조치를 둡니다. 새 조치에는 이의를 신청할 수 없습니다.';
    case 'ALREADY_CLOSED':
      return measure?.state === 'REPLACED'
        ? '이미 다른 조치로 바꿨습니다. 회원에게 변경으로 알립니다.'
        : '이미 취소한 조치입니다. 회원에게 철회로 알립니다.';
  }
}
