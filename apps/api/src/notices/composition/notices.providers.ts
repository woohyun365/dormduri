import type { Provider } from '@nestjs/common';
import { NoticesService } from '../application/notices.service.js';
import { GlobalNoticeCache } from '../cache/global-notice.cache.js';
import { DismissGlobalNoticeCommand } from '../commands/dismiss-global-notice.command.js';
import { GlobalNoticeDismissalQuery } from '../queries/global-notice-dismissal.query.js';
import { GlobalNoticeQuery } from '../queries/global-notice.query.js';
import { GlobalNoticeRepository } from '../repositories/global-notice.repository.js';
import { NoticeDismissalRepository } from '../repositories/notice-dismissal.repository.js';

export const NOTICES_PROVIDERS: Provider[] = [
  NoticesService,
  GlobalNoticeCache,
  GlobalNoticeQuery,
  GlobalNoticeDismissalQuery,
  DismissGlobalNoticeCommand,
  GlobalNoticeRepository,
  NoticeDismissalRepository,
];
