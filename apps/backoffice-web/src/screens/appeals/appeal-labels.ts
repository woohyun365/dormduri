import type {
  BackofficeAppealDecisionRequest,
  MemberMeasure,
  NicknameRestoreOutcome,
} from '@repo/shared/backoffice';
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
      if (measure?.record === 'CONTENT_MEASURE') {
        return measure.targetType === 'NICKNAME'
          ? '임시 닉네임을 바꾸기 전 닉네임으로 되돌립니다.'
          : '가린 글을 다시 보이게 합니다.';
      }
      return '조치를 취소합니다. 다른 조치의 제한은 그대로입니다.';
    case 'CHANGED':
      return '지금 조치를 끝내고 새 조치를 둡니다. 새 조치에는 이의를 신청할 수 없습니다.';
    case 'ALREADY_CLOSED':
      return measure?.state === 'REPLACED'
        ? '이미 다른 조치로 바꿨습니다. 회원에게 변경으로 알립니다.'
        : '이미 취소한 조치입니다. 회원에게 철회로 알립니다.';
  }
}

/** Why an appeal can only be upheld although its measure is there: the text is erased, or the nickname is final. */
export function onlyUpheld(measure: MemberMeasure): string {
  return measure.record === 'CONTENT_MEASURE' && measure.targetType === 'NICKNAME'
    ? '임시 닉네임이 확정돼 유지로만 끝낼 수 있습니다.'
    : '가린 글이 지워져 유지로만 끝낼 수 있습니다.';
}

/** What became of the nickname when its measure was taken back. */
export const NICKNAME_AFTER: Record<NicknameRestoreOutcome, string> = {
  RESTORED: '닉네임을 되돌렸습니다.',
  KEPT_MEMBER_CHOICE: '회원이 그사이 새 닉네임을 정해 지금 닉네임은 그대로입니다.',
  KEPT_ORIGINAL_TAKEN: '다른 회원이 전 닉네임을 쓰고 있어 지금 닉네임은 그대로입니다.',
};
