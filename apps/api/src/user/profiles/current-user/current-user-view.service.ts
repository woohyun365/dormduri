import { Injectable } from '@nestjs/common';
import type { CurrentUserResponse } from '@repo/shared/current-user';
import type { AuthenticatedUserContext } from '#platform/security/access/auth-actor-context.types.js';
import { PrismaService } from '#platform/database/prisma.service.js';
import { readAcademicIdentityEditState } from '../identity/academic/academic-identity-edit.query.js';
import { hasNicknameCooldown } from '../identity/display/nickname-cooldown.policy.js';
import { buildDisplayIdentityEditUnavailableReasons } from '../identity/display/display-identity-edit.policy.js';
import { CurrentUserSeasonStatusRegistry } from '../ports/current-user-season-status.port.js';
import { assertUserAccountIdentity } from '../../identity/account-identity-invariant.js';
import { accountIdentityIncompleteError } from '../../identity/account-identity-invariant.error.js';
import { CurrentUserQuery } from './current-user.query.js';
import {
  buildCurrentUserCapabilitySegment,
  buildCurrentUserIdentitySegment,
  buildCurrentUserMatchSegment,
  buildCurrentUserOnboardingSegment,
  buildCurrentUserServiceStateSegment,
  type CurrentUserResponseUserRecord,
} from './current-user.presenter.js';

@Injectable()
export class CurrentUserViewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly currentUserQuery: CurrentUserQuery,
    private readonly seasonStatus: CurrentUserSeasonStatusRegistry,
  ) {}

  async getCurrentUser(authUser: AuthenticatedUserContext): Promise<CurrentUserResponse> {
    const now = await this.prisma.getDatabaseNow();
    return this.getCurrentUserAt(authUser, now);
  }

  async getCurrentUserAt(
    authUser: AuthenticatedUserContext,
    now: Date,
  ): Promise<CurrentUserResponse> {
    const user = await this.currentUserQuery.getUserWithDisplayIdentity(authUser.id);
    return this.buildCurrentUserResponse(user, now);
  }

  async buildCurrentUserResponse(
    user: CurrentUserResponseUserRecord,
    now: Date,
  ): Promise<CurrentUserResponse> {
    assertUserAccountIdentity(user, (invariant) =>
      accountIdentityIncompleteError('current-user', invariant),
    );

    const season = await this.seasonStatus.getCurrentUserSeasonStatus({
      user: {
        id: user.id,
        emailVerifiedAt: user.emailVerifiedAt,
        gender: user.gender,
        campus: user.campus,
        deletedAt: user.deletedAt,
      },
      now,
    });
    const academicIdentityEdit = await readAcademicIdentityEditState(this.prisma, {
      userId: user.id,
      campus: user.campus,
      lockedBySeason: season.identityLockedBySeason,
      now,
    });
    const identity = buildCurrentUserIdentitySegment(user);

    return {
      ...identity,
      seasonProfile: season.seasonProfile,
      selection: season.selection,
      match: buildCurrentUserMatchSegment(season.activeMatch),
      capabilities: buildCurrentUserCapabilitySegment(
        season,
        buildDisplayIdentityEditUnavailableReasons({
          nicknameLockedBySeason: season.identityLockedBySeason,
          nicknameCooldownActive: hasNicknameCooldown(user.displayIdentity.nicknameChangedAt, now),
        }),
        academicIdentityEdit,
      ),
      onboarding: buildCurrentUserOnboardingSegment(user.dismissedNotices ?? []),
      serviceState: buildCurrentUserServiceStateSegment(season.serviceState),
    };
  }
}
