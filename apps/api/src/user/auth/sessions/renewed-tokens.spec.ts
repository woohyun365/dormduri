import { describe, expect, it } from 'vitest';
import { createOpaqueToken, hashOpaqueToken, parseOpaqueToken } from './opaque-token.js';
import {
  createRenewalSeed,
  deriveRenewedTokens,
  findUnusedRenewedTokens,
} from './renewed-tokens.js';

describe('renewed tokens', () => {
  const replaced = createOpaqueToken('session-1');
  const seed = createRenewalSeed();
  const tokens = deriveRenewedTokens('session-1', replaced, seed);
  const session = {
    id: 'session-1',
    refreshTokenHash: tokens.renewalTokenHash,
    previousRefreshTokenHash: hashOpaqueToken(replaced),
    renewalSeed: seed,
  };
  const presented = (token: string) => ({ token, tokenHash: hashOpaqueToken(token) });

  it('are two opaque tokens of the session', () => {
    expect(parseOpaqueToken(tokens.accessToken)).toEqual({
      sessionId: 'session-1',
      tokenHash: tokens.accessTokenHash,
    });
    expect(parseOpaqueToken(tokens.renewalToken)).toEqual({
      sessionId: 'session-1',
      tokenHash: tokens.renewalTokenHash,
    });
    expect(tokens.accessToken).not.toBe(tokens.renewalToken);
  });

  it('are the same for the same token and seed, and others when either differs', () => {
    expect(deriveRenewedTokens('session-1', replaced, seed)).toEqual(tokens);
    for (const other of [
      deriveRenewedTokens('session-1', replaced, createRenewalSeed()),
      deriveRenewedTokens('session-1', createOpaqueToken('session-1'), seed),
    ]) {
      expect(other.accessToken).not.toBe(tokens.accessToken);
      expect(other.renewalToken).not.toBe(tokens.renewalToken);
    }
  });

  it('are found again for the token they replaced', () => {
    expect(findUnusedRenewedTokens(session, presented(replaced))).toEqual(tokens);
  });

  it.each([
    ['another token', session, createOpaqueToken('session-1')],
    ['the renewed token itself', session, tokens.renewalToken],
    ['tokens that were used', { ...session, renewalSeed: null }, replaced],
    [
      'a session renewed again without a seed',
      { ...session, refreshTokenHash: hashOpaqueToken(createOpaqueToken('session-1')) },
      replaced,
    ],
    ['a session that was never renewed', { ...session, previousRefreshTokenHash: null }, replaced],
  ])('are not found for %s', (_, row, token) => {
    expect(findUnusedRenewedTokens(row, presented(token))).toBeNull();
  });
});
