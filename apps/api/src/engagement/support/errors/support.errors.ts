import {
  SUPPORT_APPEAL_ALREADY_SUBMITTED_CODE,
  SUPPORT_APPEAL_DECISION_FINAL_CODE,
  SUPPORT_TICKET_CATEGORY_RESTRICTED_CODE,
} from '@repo/shared/support';
import {
  badRequestError,
  conflictError,
  forbiddenError,
  notFoundError,
  tooManyRequestsError,
} from '#platform/http/api-error.js';

export const supportErrors = {
  ticketNotFound() {
    return notFoundError('SUPPORT_TICKET_NOT_FOUND', '문의 티켓을 찾을 수 없습니다.');
  },
  ticketClosed() {
    return conflictError('SUPPORT_TICKET_CLOSED', '종료된 문의에는 메시지를 추가할 수 없습니다.');
  },
  ticketNotClosed() {
    return conflictError('SUPPORT_TICKET_NOT_CLOSED', '닫힌 문의만 목록에서 지울 수 있습니다.');
  },
  /** The exception filter answers `retryAfterSeconds` as `Retry-After` too. */
  ticketRateLimited(input: { retryAt: Date; now: Date }) {
    return tooManyRequestsError(
      'SUPPORT_TICKET_RATE_LIMITED',
      '문의를 너무 많이 보냈습니다. 잠시 후 다시 보내 주세요.',
      {
        retryAt: input.retryAt.toISOString(),
        retryAfterSeconds: Math.ceil((input.retryAt.getTime() - input.now.getTime()) / 1000),
      },
    );
  },
  /** A suspended or banned member opens only appeals and privacy requests (SC-R7). */
  ticketCategoryRestricted() {
    return forbiddenError(
      SUPPORT_TICKET_CATEGORY_RESTRICTED_CODE,
      '이용이 정지된 동안에는 이의 신청과 개인정보 요청만 새로 보낼 수 있어요.',
    );
  },
  relatedReportRequired() {
    return badRequestError(
      'SUPPORT_RELATED_REPORT_REQUIRED',
      '신고 처리 이의 신청에는 신고 접수 ID가 필요합니다.',
    );
  },
  relatedReportNotFound() {
    return notFoundError(
      'SUPPORT_RELATED_REPORT_NOT_FOUND',
      '연결할 수 있는 신고 내역을 찾을 수 없습니다.',
    );
  },
  relatedEnforcementNoticeRequired() {
    return badRequestError(
      'SUPPORT_RELATED_ENFORCEMENT_NOTICE_REQUIRED',
      '이용 제한 이의 신청에는 이용 제한 내역 ID가 필요합니다.',
    );
  },
  /** A measure takes one appeal, whatever became of it (IE-R9). */
  appealAlreadySubmitted() {
    return conflictError(
      SUPPORT_APPEAL_ALREADY_SUBMITTED_CODE,
      '이 조치에는 이미 이의를 신청했어요.',
    );
  },
  /** The measure came from the final decision on an appeal (IE-R9). */
  appealDecisionFinal() {
    return conflictError(
      SUPPORT_APPEAL_DECISION_FINAL_CODE,
      '이의 신청 결과로 변경된 조치라 이의를 신청할 수 없습니다.',
    );
  },
  relatedEnforcementNoticeNotFound() {
    return notFoundError(
      'SUPPORT_RELATED_ENFORCEMENT_NOTICE_NOT_FOUND',
      '연결할 수 있는 이용 제한 내역을 찾을 수 없습니다.',
    );
  },
  faqNotFound() {
    return notFoundError('SUPPORT_FAQ_NOT_FOUND', 'FAQ를 찾을 수 없습니다.');
  },
} as const;
