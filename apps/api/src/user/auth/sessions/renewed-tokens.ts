import { hkdfSync, randomBytes } from 'node:crypto';
import { formatOpaqueToken, hashOpaqueToken, safeCompareTokenHash } from './opaque-token.js';

const SEED_BYTES = 32;
const SECRET_BYTES = 32;

export interface RenewedTokens {
  accessToken: string;
  accessTokenHash: string;
  renewalToken: string;
  renewalTokenHash: string;
}

export function createRenewalSeed(): string {
  return randomBytes(SEED_BYTES).toString('base64url');
}

/**
 * The tokens a renewal answers, made from the token it replaces and a random seed (AU-R85). The same two always make the
 * same tokens, so a renewal asked again is answered the same. Neither is enough alone: the row has the seed and only the
 * hash of the token, and the client has the token and never sees the seed.
 */
export function deriveRenewedTokens(
  sessionId: string,
  replacedToken: string,
  seed: string,
): RenewedTokens {
  const make = (kind: 'access' | 'renewal') => {
    const secret = hkdfSync(
      'sha256',
      replacedToken,
      Buffer.from(seed, 'base64url'),
      `dormduri session ${kind} token`,
      SECRET_BYTES,
    );
    return formatOpaqueToken(sessionId, Buffer.from(secret));
  };
  const accessToken = make('access');
  const renewalToken = make('renewal');
  return {
    accessToken,
    accessTokenHash: hashOpaqueToken(accessToken),
    renewalToken,
    renewalTokenHash: hashOpaqueToken(renewalToken),
  };
}

/**
 * The tokens of the session's latest renewal, for the token that renewal replaced, while they are unused. Null for any
 * other token, once they were used (the seed is gone), and when the current token was not made from this seed.
 */
export function findUnusedRenewedTokens(
  session: {
    id: string;
    refreshTokenHash: string | null;
    previousRefreshTokenHash: string | null;
    renewalSeed: string | null;
  },
  presented: { token: string; tokenHash: string },
): RenewedTokens | null {
  if (
    !session.renewalSeed ||
    !session.refreshTokenHash ||
    !session.previousRefreshTokenHash ||
    !safeCompareTokenHash(session.previousRefreshTokenHash, presented.tokenHash)
  ) {
    return null;
  }
  const tokens = deriveRenewedTokens(session.id, presented.token, session.renewalSeed);
  return safeCompareTokenHash(session.refreshTokenHash, tokens.renewalTokenHash) ? tokens : null;
}
