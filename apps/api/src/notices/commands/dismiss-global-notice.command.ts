import { Injectable } from '@nestjs/common';
import { noticeErrors } from '../errors/notices.errors.js';
import { GlobalNoticeRepository } from '../repositories/global-notice.repository.js';
import { NoticeDismissalRepository } from '../repositories/notice-dismissal.repository.js';

@Injectable()
export class DismissGlobalNoticeCommand {
  constructor(
    private readonly notices: GlobalNoticeRepository,
    private readonly dismissals: NoticeDismissalRepository,
  ) {}

  /** A draft, scheduled, withdrawn or ended notice answers like a missing one: the member must not learn it exists. */
  async execute(input: { userId: string; noticeId: string }): Promise<void> {
    const notice = await this.notices.findPublishedById(input.noticeId);
    // The notice can go between the two steps: back to a draft, then discarded.
    if (!notice || !(await this.dismissals.add(input))) {
      throw noticeErrors.notFound();
    }
  }
}
