import {
  ACTIVE_MATCH_UNMATCH_REFUSAL_CODES,
  type ActiveMatchUnmatchRefusalCode,
} from '@repo/shared/match/contract';

/** For a refusal the home does not know, and when the service cannot be reached. */
export const ACTIVE_MATCH_ACTION_FAILED_MESSAGE = '매칭 해제 요청을 처리하지 못했어요.';

const messagesByCode: Record<ActiveMatchUnmatchRefusalCode, string> = {
  ACTIVE_MATCH_UNMATCH_REQUEST_NOT_ALLOWED: '현재 상태에서는 매칭 취소 요청을 보낼 수 없습니다.',
  ACTIVE_MATCH_UNMATCH_REQUEST_ALREADY_SUBMITTED: '이미 매칭 취소 요청을 보냈습니다.',
  ACTIVE_MATCH_UNMATCH_REQUEST_CANCEL_NOT_ALLOWED:
    '현재 상태에서는 매칭 취소 요청을 철회할 수 없습니다.',
  ACTIVE_MATCH_NOT_FOUND: '현재 활성화된 매칭 관계를 찾을 수 없습니다.',
};

/**
 * What the home says when asking to end the match, or taking that back, was refused. The words follow the error code;
 * the answer's own message is for the records (fe.ds.copy-authority).
 */
export function activeMatchActionErrorMessage(code: unknown): string {
  const known = ACTIVE_MATCH_UNMATCH_REFUSAL_CODES.find((refusal) => refusal === code);
  return known === undefined ? ACTIVE_MATCH_ACTION_FAILED_MESSAGE : messagesByCode[known];
}
