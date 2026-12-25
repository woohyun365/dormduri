import type {
  CurrentUserResponse,
  DismissCurrentUserOnboardingNoticeRequest,
} from '@repo/shared/current-user';
import type { AuthenticatedUserContext } from '../../platform/security/access/auth-actor-context.types.js';
import type { PrismaService } from '../../platform/database/prisma.service.js';
import { dismissOnboardingNotice } from './onboarding-notice.repository.js';
import { assertSupportedOnboardingNoticeKey } from './onboarding-notice.policy.js';

export interface DismissOnboardingNoticeCommandDeps {
  prisma: PrismaService;
  // Current-user readback after the write. The current-user screen is assembled above accounts
  // (profiles), so the caller injects it instead of accounts importing it.
  readCurrentUser: (authUser: AuthenticatedUserContext) => Promise<CurrentUserResponse>;
}

export function createDismissOnboardingNoticeCommand(deps: DismissOnboardingNoticeCommandDeps) {
  async function dismissCurrentUserOnboardingNotice(
    authUser: AuthenticatedUserContext,
    input: DismissCurrentUserOnboardingNoticeRequest,
  ): Promise<CurrentUserResponse> {
    const noticeKey = assertSupportedOnboardingNoticeKey(input.noticeKey);
    const now = await deps.prisma.getDatabaseNow();
    await dismissOnboardingNotice(deps.prisma, {
      userId: authUser.id,
      noticeKey,
      dismissedAt: now,
    });

    return deps.readCurrentUser(authUser);
  }

  return {
    dismissCurrentUserOnboardingNotice,
  };
}
