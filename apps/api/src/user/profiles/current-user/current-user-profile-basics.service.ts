import { Injectable } from '@nestjs/common';
import type { CorrectProfileBasicsRequest, ProfileBasicsEditState } from '@repo/account-contract';
import type { Prisma } from '@repo/database/client';
import type { CurrentUserResponse } from '@repo/shared/current-user';
import { PrismaService } from '#platform/database/prisma.service.js';
import type { AuthenticatedUserContext } from '#platform/security/access/auth-actor-context.types.js';
import { findUserWithDisplayIdentity } from '../../accounts/records/user-with-display-identity.reader.js';
import { currentUserErrors } from '../errors/current-user.errors.js';
import { correctProfileBasicsTx } from '../identity/basics/correct-profile-basics.command.js';
import { buildProfileBasicsEditState } from '../identity/basics/profile-basics-edit.policy.js';
import { IdentityEditLockRegistry } from '../ports/identity-edit-lock.port.js';
import { UnregisteredParticipationRegistry } from '../ports/unregistered-participation.port.js';
import { CurrentUserViewService } from './current-user-view.service.js';

/** Whether the member can correct the campus and the gender now, and the correction (profile-model.md PM-R171, PM-R172). */
@Injectable()
export class CurrentUserProfileBasicsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly identityEditLock: IdentityEditLockRegistry,
    private readonly unregisteredParticipation: UnregisteredParticipationRegistry,
    private readonly currentUserView: CurrentUserViewService,
  ) {}

  async readEditState({ id: userId }: AuthenticatedUserContext): Promise<ProfileBasicsEditState> {
    const now = await this.prisma.getDatabaseNow();
    const basics = await this.prisma.userProfileBasics.findUnique({
      where: { userId },
      select: { campus: true, campusCorrectionRemaining: true, genderCorrectionRemaining: true },
    });
    if (!basics) throw currentUserErrors.accountAlreadyDeleted();
    const lockedBySeason = await this.identityEditLock.isLockedBySeason(
      this.prisma,
      { id: userId, campus: basics.campus },
      now,
    );
    return buildProfileBasicsEditState({ ...basics, lockedBySeason });
  }

  async correct(
    authUser: AuthenticatedUserContext,
    correction: CorrectProfileBasicsRequest,
  ): Promise<CurrentUserResponse> {
    const now = await this.prisma.getDatabaseNow();
    await this.prisma.runSerializableTransaction(async (tx: Prisma.TransactionClient) => {
      const user = await findUserWithDisplayIdentity(tx, authUser.id);
      // A withdrawal deletes the basics in its own transaction, so a withdrawn member reads as missing.
      if (!user || user.deletedAt) throw currentUserErrors.accountAlreadyDeleted();
      await correctProfileBasicsTx(
        tx,
        {
          identityEditLock: this.identityEditLock,
          unregisteredParticipation: this.unregisteredParticipation,
        },
        { user, correction, now },
      );
    });
    return this.currentUserView.getCurrentUser(authUser);
  }
}
