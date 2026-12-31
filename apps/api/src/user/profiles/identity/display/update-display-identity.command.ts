import type { UpdateCurrentUserDisplayIdentityMutationResult } from '@repo/account-contract';
import { changeOwnNickname, MemberNicknameChangeError } from '@repo/account-data-access';
import type { Prisma } from '@repo/database/client';
import type { UserWithDisplayIdentityRecord } from '../../../accounts/records/user-with-display-identity.select.js';
import { currentUserErrors } from '../../errors/current-user.errors.js';
import type { IdentityEditLockPort } from '../../ports/identity-edit-lock.port.js';
import { hasNicknameCooldown } from './nickname-cooldown.policy.js';
import { assertDisplayIdentity, isSameNickname } from './display-identity.repository.js';
import type {
  DisplayIdentityNicknamePolicyService,
  ParsedDisplayIdentityNickname,
} from './display-identity-nickname-policy.service.js';
import {
  applyDisplayIdentityNicknamePolicyForUser,
  parseDisplayIdentityNicknameForUser,
} from './display-identity-nickname-user-error.js';
import type { ReplacedNicknamePolicy } from './replaced-nickname-policy.service.js';

export interface UpdateDisplayIdentityCommandDeps {
  identityEditLock: IdentityEditLockPort;
  nicknamePolicy: DisplayIdentityNicknamePolicyService;
  replacedNickname: Pick<ReplacedNicknamePolicy, 'assertNotReplaced'>;
}

/** A change made meanwhile started the wait again; a nickname another member took first is taken. */
function refuseNicknameChange(error: unknown): never {
  if (error instanceof MemberNicknameChangeError) {
    throw error.code === 'NICKNAME_TAKEN'
      ? currentUserErrors.nicknameAlreadyTaken()
      : currentUserErrors.nicknameCooldownActive();
  }
  throw error;
}

export function createUpdateDisplayIdentityCommand(deps: UpdateDisplayIdentityCommandDeps) {
  function parseDisplayIdentityNickname(nickname: string): ParsedDisplayIdentityNickname {
    return parseDisplayIdentityNicknameForUser(deps.nicknamePolicy, nickname);
  }

  async function applySelfServiceNicknameChange(
    txUser: UserWithDisplayIdentityRecord,
    parsedNickname: ParsedDisplayIdentityNickname,
    now: Date,
    tx: Prisma.TransactionClient,
  ): Promise<UpdateCurrentUserDisplayIdentityMutationResult> {
    const displayIdentity = assertDisplayIdentity(txUser.displayIdentity);

    if (isSameNickname(displayIdentity, parsedNickname)) {
      return {
        attempted: true,
        changed: false,
        noOpReason: 'SAME_NICKNAME',
      };
    }

    if (await deps.identityEditLock.isLockedBySeason(tx, txUser, now)) {
      throw currentUserErrors.nicknameLockedBySeason();
    }

    if (hasNicknameCooldown(displayIdentity.nicknameChangedAt, now)) {
      throw currentUserErrors.nicknameCooldownActive();
    }

    await applyDisplayIdentityNicknamePolicyForUser(async () => {
      await deps.nicknamePolicy.assertModerationAccepted(parsedNickname);
      await deps.replacedNickname.assertNotReplaced(tx, txUser.id, parsedNickname);
      await deps.nicknamePolicy.assertAvailable(parsedNickname, {
        client: tx,
        excludeUserId: txUser.id,
      });
    });
    await changeOwnNickname(tx, {
      userId: txUser.id,
      current: {
        nickname: displayIdentity.nickname,
        normalized: displayIdentity.nicknameNormalized,
        nicknameChangedAt: displayIdentity.nicknameChangedAt,
      },
      next: { nickname: parsedNickname.value, normalized: parsedNickname.normalized },
      now,
    }).catch(refuseNicknameChange);

    return {
      attempted: true,
      changed: true,
      noOpReason: null,
    };
  }

  return {
    parseDisplayIdentityNickname,
    applySelfServiceNicknameChange,
  };
}
