import { Inject, Injectable } from '@nestjs/common';
import type {
  CurrentUserResponse,
  DismissCurrentUserOnboardingNoticeRequest,
  UpdateCurrentUserResponse,
} from '@repo/shared/current-user';
import { createDismissOnboardingNoticeCommand } from '../../accounts/onboarding/dismiss-onboarding-notice.command.js';
import type { AuthenticatedUserContext } from '../../auth/application/auth-actor-context.types.js';
import { PrismaService } from '../../platform/database/prisma.service.js';
import {
  SEASON_CONTEXT_PORT,
  type SeasonContextPort,
} from '../../seasons/ports/season-context.port.js';
import { DisplayIdentityNicknamePolicyService } from '../identity/display/display-identity-nickname-policy.service.js';
import { CurrentUserViewService } from './current-user-view.service.js';
import { createUserUpdateOwner, type UpdateCurrentUserInput } from './user-update-owner.js';

// Controller-facing facade for the current-user screen (`api/users/me`): the read model, self-service
// display/academic identity updates (profiles owner), and the onboarding notice dismissal whose write
// accounts owns. Account deletion is an account-lifecycle route.
@Injectable()
export class CurrentUserService {
  private readonly updateOwner;
  private readonly onboardingOwner;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(SEASON_CONTEXT_PORT)
    private readonly seasonsService: SeasonContextPort,
    private readonly nicknamePolicy: DisplayIdentityNicknamePolicyService,
    private readonly currentUserViewService: CurrentUserViewService,
  ) {
    this.updateOwner = createUserUpdateOwner({
      prisma: this.prisma,
      seasonsService: this.seasonsService,
      nicknamePolicy: this.nicknamePolicy,
      currentUserViewService: this.currentUserViewService,
    });
    this.onboardingOwner = createDismissOnboardingNoticeCommand({
      prisma: this.prisma,
      readCurrentUser: (authUser) => this.currentUserViewService.getCurrentUser(authUser),
    });
  }

  async getCurrentUser(authUser: AuthenticatedUserContext): Promise<CurrentUserResponse> {
    return this.currentUserViewService.getCurrentUser(authUser);
  }

  async updateCurrentUser(
    authUser: AuthenticatedUserContext,
    input: UpdateCurrentUserInput,
  ): Promise<UpdateCurrentUserResponse> {
    return this.updateOwner.updateCurrentUser(authUser, input);
  }

  async dismissCurrentUserOnboardingNotice(
    authUser: AuthenticatedUserContext,
    input: DismissCurrentUserOnboardingNoticeRequest,
  ): Promise<CurrentUserResponse> {
    return this.onboardingOwner.dismissCurrentUserOnboardingNotice(authUser, input);
  }
}
