import {
  badRequestError,
  notFoundError,
  tooManyRequestsError,
} from '../../../platform/http/api-error.js';

export const reportErrors = {
  invalidReportRequest() {
    return badRequestError('INVALID_REPORT_REQUEST', '신고 요청 본문이 올바르지 않습니다.');
  },

  /** A report of another member answers the same, so an id tells nothing. */
  reportNotFound() {
    return notFoundError('REPORT_NOT_FOUND', '신고 내역을 찾을 수 없습니다.');
  },

  /** The exception filter answers `retryAfterSeconds` as `Retry-After` too. */
  reportRateLimited(input: { retryAt: Date; now: Date }) {
    return tooManyRequestsError(
      'REPORT_RATE_LIMITED',
      '신고를 너무 많이 보냈습니다. 잠시 후 다시 보내 주세요.',
      {
        retryAt: input.retryAt.toISOString(),
        retryAfterSeconds: Math.ceil((input.retryAt.getTime() - input.now.getTime()) / 1000),
      },
    );
  },

  targetNotReportable() {
    return notFoundError('REPORT_TARGET_NOT_REPORTABLE', '신고할 수 없는 대상입니다.');
  },

  targetNotSupported() {
    return badRequestError('REPORT_TARGET_NOT_SUPPORTED', '아직 지원하지 않는 신고 대상입니다.');
  },
};
