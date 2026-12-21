import { Injectable } from '@nestjs/common';
import type { ListGlobalNoticesQuery } from '@repo/shared/notices';
import { GlobalNoticeCache } from '../cache/global-notice.cache.js';
import { DismissGlobalNoticeCommand } from '../commands/dismiss-global-notice.command.js';
import { GlobalNoticeDismissalQuery } from '../queries/global-notice-dismissal.query.js';

@Injectable()
export class NoticesService {
  constructor(
    private readonly notices: GlobalNoticeCache,
    private readonly dismissals: GlobalNoticeDismissalQuery,
    private readonly dismiss: DismissGlobalNoticeCommand,
  ) {}

  listGlobalNotices(query: ListGlobalNoticesQuery) {
    return this.notices.list(query);
  }

  getGlobalNoticeBanner() {
    return this.notices.banner();
  }

  getGlobalNotice(noticeId: string) {
    return this.notices.get(noticeId);
  }

  listGlobalNoticeDismissals(userId: string) {
    return this.dismissals.list(userId);
  }

  dismissGlobalNotice(userId: string, noticeId: string) {
    return this.dismiss.execute({ userId, noticeId });
  }
}
