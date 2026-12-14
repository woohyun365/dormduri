import { Injectable } from '@nestjs/common';
import { isPasswordHashCapacityUnavailableError } from '../credentials/password-hashing/password-hash-admission.service.js';
import { hashPassword } from '../credentials/password-hashing/password-hash.js';

// Public auth capability for account registration (account-lifecycle signup): computes the signup
// password hash and reads hash capacity rejection without exposing the hash implementation. Raw
// password hashing stays inside auth.
@Injectable()
export class AuthPasswordHasher {
  hashSignupPassword(password: string): Promise<string> {
    return hashPassword(password, 'signup_hash');
  }

  // Retry-After seconds when the error is a password hash capacity rejection, otherwise null.
  capacityUnavailableRetryAfterSeconds(error: unknown): number | null {
    return isPasswordHashCapacityUnavailableError(error) ? error.retryAfterSeconds : null;
  }
}
