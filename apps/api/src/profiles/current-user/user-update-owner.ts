import type { CurrentUserResponse, UpdateCurrentUserResponse } from '@repo/shared/current-user';
import type {
  UpdateCurrentUserAcademicIdentityRequest,
  UpdateCurrentUserAcademicIdentityMutationResult,
  UpdateCurrentUserDisplayIdentityMutationResult,
} from '@repo/account-contract';
import type { AuthenticatedUserContext } from '../../platform/security/access/auth-actor-context.types.js';
import { PrismaService } from '../../platform/database/prisma.service.js';
import { CurrentUserViewService } from './current-user-view.service.js';
import { currentUserErrors } from '../errors/current-user.errors.js';
import { createUpdateAcademicIdentityCommand } from '../identity/academic/update-academic-identity.command.js';
import {
  createUpdateDisplayIdentityCommand,
  type UpdateDisplayIdentityCommandDeps,
} from '../identity/display/update-display-identity.command.js';
import type { IdentityEditLockPort } from '../ports/identity-edit-lock.port.js';
import type { DisplayIdentityNicknamePolicyService } from '../identity/display/display-identity-nickname-policy.service.js';
import {
  findUserWithDisplayIdentity,
  type UserDisplayIdentityReaderClient,
} from '../../accounts/records/user-with-display-identity.reader.js';
import type { UserWithDisplayIdentityRecord } from '../../accounts/records/user-with-display-identity.select.js';

async function getUserWithDisplayIdentity(
  client: UserDisplayIdentityReaderClient,
  userId: string,
): Promise<UserWithDisplayIdentityRecord> {
  const user = await findUserWithDisplayIdentity(client, userId);
  if (!user) {
    throw new Error('[CurrentUserService] authenticated user not found');
  }
  return user;
}

export interface UpdateCurrentUserInput {
  displayIdentity?: {
    nickname: string;
  };
  academicIdentity?: UpdateCurrentUserAcademicIdentityRequest;
}

interface UserUpdateOwnerDeps {
  prisma: PrismaService;
  identityEditLock: IdentityEditLockPort;
  nicknamePolicy: DisplayIdentityNicknamePolicyService;
  replacedNickname: UpdateDisplayIdentityCommandDeps['replacedNickname'];
  currentUserViewService: CurrentUserViewService;
}

export function createUserUpdateOwner(deps: UserUpdateOwnerDeps) {
  const displayIdentityCommand = createUpdateDisplayIdentityCommand({
    identityEditLock: deps.identityEditLock,
    nicknamePolicy: deps.nicknamePolicy,
    replacedNickname: deps.replacedNickname,
  });
  const academicIdentityCommand = createUpdateAcademicIdentityCommand({
    identityEditLock: deps.identityEditLock,
  });

  async function updateCurrentUser(
    authUser: AuthenticatedUserContext,
    input: UpdateCurrentUserInput,
  ): Promise<UpdateCurrentUserResponse> {
    const now = await deps.prisma.getDatabaseNow();
    const user = await getUserWithDisplayIdentity(deps.prisma, authUser.id);
    let displayIdentityMutation: UpdateCurrentUserDisplayIdentityMutationResult = {
      attempted: false,
      changed: false,
      noOpReason: null,
    };
    let academicIdentityMutation: UpdateCurrentUserAcademicIdentityMutationResult = {
      attempted: false,
      changed: false,
      noOpReason: null,
    };

    if (!input.displayIdentity && !input.academicIdentity) {
      return buildUpdateCurrentUserResponse(
        await deps.currentUserViewService.buildCurrentUserResponse(user, now),
        displayIdentityMutation,
        academicIdentityMutation,
      );
    }

    const parsedNickname = input.displayIdentity
      ? displayIdentityCommand.parseDisplayIdentityNickname(input.displayIdentity.nickname)
      : null;
    const parsedAcademicIdentity = input.academicIdentity
      ? academicIdentityCommand.parseAcademicIdentity(input.academicIdentity)
      : null;

    const transactionResult = await deps.prisma.runSerializableTransaction(async (tx) => {
      const txUser = await getUserWithDisplayIdentity(tx, authUser.id);
      if (txUser.deletedAt) {
        throw currentUserErrors.accountAlreadyDeleted();
      }

      let txDisplayIdentityMutation: UpdateCurrentUserDisplayIdentityMutationResult = {
        attempted: false,
        changed: false,
        noOpReason: null,
      };
      let txAcademicIdentityMutation: UpdateCurrentUserAcademicIdentityMutationResult = {
        attempted: false,
        changed: false,
        noOpReason: null,
      };

      if (parsedNickname) {
        txDisplayIdentityMutation = await displayIdentityCommand.applySelfServiceNicknameChange(
          txUser,
          parsedNickname,
          now,
          tx,
        );
      }

      if (parsedAcademicIdentity) {
        txAcademicIdentityMutation = await academicIdentityCommand.applyAcademicIdentityChange(
          txUser,
          parsedAcademicIdentity,
          now,
          tx,
        );
      }

      return {
        displayIdentity: txDisplayIdentityMutation,
        academicIdentity: txAcademicIdentityMutation,
      };
    });
    displayIdentityMutation = transactionResult.displayIdentity;
    academicIdentityMutation = transactionResult.academicIdentity;

    return buildUpdateCurrentUserResponse(
      await deps.currentUserViewService.buildCurrentUserResponse(
        await getUserWithDisplayIdentity(deps.prisma, authUser.id),
        now,
      ),
      displayIdentityMutation,
      academicIdentityMutation,
    );
  }

  return {
    updateCurrentUser,
  };
}

function buildUpdateCurrentUserResponse(
  currentUser: CurrentUserResponse,
  displayIdentity: UpdateCurrentUserDisplayIdentityMutationResult,
  academicIdentity: UpdateCurrentUserAcademicIdentityMutationResult = {
    attempted: false,
    changed: false,
    noOpReason: null,
  },
): UpdateCurrentUserResponse {
  return {
    currentUser,
    mutation: {
      displayIdentity,
      academicIdentity,
    },
  };
}
