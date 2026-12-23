import { Injectable } from '@nestjs/common';
import type { GlobalNoticeDismissalListResponse } from '@repo/shared/notices';
import { NoticeDismissalRepository } from '../repositories/notice-dismissal.repository.js';

@Injectable()
export class GlobalNoticeDismissalQuery {
  constructor(private readonly dismissals: NoticeDismissalRepository) {}

  async list(userId: string): Promise<GlobalNoticeDismissalListResponse> {
    return { noticeIds: await this.dismissals.listVisibleNoticeIds(userId) };
  }
}
