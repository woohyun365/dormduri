import { notFoundError } from '../../../platform/http/api-error.js';

export const enforcementErrors = {
  /** A notice of another member answers the same, so an id tells nothing. */
  enforcementNoticeNotFound() {
    return notFoundError('ENFORCEMENT_NOTICE_NOT_FOUND', '이용 제한 내역을 찾을 수 없습니다.');
  },
};
