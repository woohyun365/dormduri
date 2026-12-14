import {
  SERVICE_INTRO_NOTICE_KEY,
  type DismissCurrentUserOnboardingNoticeRequest,
} from '@repo/shared/current-user';
import { accountsErrors } from '../errors/accounts.errors.js';

export type SupportedOnboardingNoticeKey = typeof SERVICE_INTRO_NOTICE_KEY;

export function assertSupportedOnboardingNoticeKey(
  noticeKey: DismissCurrentUserOnboardingNoticeRequest['noticeKey'],
): SupportedOnboardingNoticeKey {
  if (noticeKey !== SERVICE_INTRO_NOTICE_KEY) {
    throw accountsErrors.invalidPatch('지원하지 않는 onboarding noticeKey입니다.', 'noticeKey');
  }

  return SERVICE_INTRO_NOTICE_KEY;
}
