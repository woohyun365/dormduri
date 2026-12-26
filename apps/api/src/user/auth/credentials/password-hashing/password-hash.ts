import { hash as argonHash, verify as argonVerify } from '@node-rs/argon2';
import {
  runPasswordHashOperation,
  type AuthPasswordHashOperation,
} from './password-hash-admission.service.js';

export const AUTH_PASSWORD_HASH_OPTIONS = {
  algorithm: 2,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
} as const;

export const AUTH_LOGIN_CANONICAL_DUMMY_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$MWixdBrCJzdfkLsFr93j5g$28iUudH+D3OHVyH1ygvinFZfjeIFtau/TfZA+K8zDIA';

// The encoded form an argon2id hash with AUTH_PASSWORD_HASH_OPTIONS has: version 19, those cost parameters, a 16-byte salt
// and a 32-byte output (unpadded base64). A hash with other parameters still verifies, but a stored credential should come
// from the parameters Auth uses now.
const CURRENT_AUTH_PASSWORD_HASH = new RegExp(
  `^\\$argon2id\\$v=19\\$m=${AUTH_PASSWORD_HASH_OPTIONS.memoryCost},t=${AUTH_PASSWORD_HASH_OPTIONS.timeCost},p=${AUTH_PASSWORD_HASH_OPTIONS.parallelism}\\$[A-Za-z0-9+/]{22}\\$[A-Za-z0-9+/]{43}$`,
);

export function isCurrentAuthPasswordHash(hash: string): boolean {
  return CURRENT_AUTH_PASSWORD_HASH.test(hash);
}

// For a one-off CLI process: hashes outside the server's hash admission (that bounds concurrent requests in the API).
export function hashPasswordOutsideServer(password: string): Promise<string> {
  return argonHash(password, AUTH_PASSWORD_HASH_OPTIONS);
}

export async function hashPassword(
  password: string,
  operation: AuthPasswordHashOperation = 'support',
): Promise<string> {
  return runPasswordHashOperation(operation, 'hash', () =>
    argonHash(password, AUTH_PASSWORD_HASH_OPTIONS),
  );
}

export async function verifyPasswordHash(
  hash: string,
  password: string,
  operation: AuthPasswordHashOperation = 'support',
): Promise<boolean> {
  return runPasswordHashOperation(operation, 'verify', () => argonVerify(hash, password));
}
