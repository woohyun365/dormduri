import { Injectable } from '@nestjs/common';
import { parseNewPasswordStructure } from '@repo/account-contract';
import { isPasswordHashCapacityUnavailableError } from '../credentials/password-hashing/password-hash-admission.service.js';
import {
  hashPassword,
  hashPasswordOutsideServer,
  isCurrentAuthPasswordHash,
} from '../credentials/password-hashing/password-hash.js';

// Public auth capability for account registration (account-lifecycle signup and the synthetic account CLI): computes
// a password hash, checks that a given hash uses the current Auth parameters and reads hash capacity rejection without
// exposing the hash implementation. Raw password hashing stays inside auth.
@Injectable()
export class AuthPasswordHasher {
  hashSignupPassword(password: string): Promise<string> {
    return hashPassword(password, 'signup_hash');
  }

  // The synthetic account CLI on the Owner's computer: one process, so no server hash admission.
  // null when Auth would not take the password as a new password (length up to the policy maximum, printable ASCII,
  // no whitespace): the deploy smoke changes the password and sends it back through change-password.
  async hashOperatorPassword(password: string): Promise<string | null> {
    if (!parseNewPasswordStructure(password).ok) return null;
    return hashPasswordOutsideServer(password);
  }

  // A stored synthetic account hash comes from the Owner's computer; the one-off refuses one whose parameters differ from
  // the ones Auth uses now, so the account logs in like any signup credential.
  isCurrentParameterHash(hash: string): boolean {
    return isCurrentAuthPasswordHash(hash);
  }

  // Retry-After seconds when the error is a password hash capacity rejection, otherwise null.
  capacityUnavailableRetryAfterSeconds(error: unknown): number | null {
    return isPasswordHashCapacityUnavailableError(error) ? error.retryAfterSeconds : null;
  }
}
