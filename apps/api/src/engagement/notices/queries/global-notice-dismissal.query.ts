import { Injectable } from '@nestjs/common';
import type { GlobalNoticeDismissalListResponse } from '@repo/shared/notices';
import { GLOBAL_NOTICE_CACHE_TTL_MS } from '../cache/global-notice.cache.js';
import { NoticeDismissalRepository } from '../repositories/notice-dismissal.repository.js';

/**
 * How long a withdrawn notice stays in the record: a band answer kept before the withdrawal still holds the notice, and
 * without the record the member would see again what they closed. Twice the reuse time, for the answer's way to the page.
 */
export const WITHDRAWN_NOTICE_RECORD_MS = 2 * GLOBAL_NOTICE_CACHE_TTL_MS;

@Injectable()
export class GlobalNoticeDismissalQuery {
  constructor(private readonly dismissals: NoticeDismissalRepository) {}

  async list(userId: string): Promise<GlobalNoticeDismissalListResponse> {
    return {
      noticeIds: await this.dismissals.listNoticeIds({
        userId,
        withdrawnWithinMs: WITHDRAWN_NOTICE_RECORD_MS,
      }),
    };
  }
}
