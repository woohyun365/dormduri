import { REGISTRATION_BLOCK_MAX_YEARS } from '@repo/safety-contract';
import type { RegistrationBlock } from '#compliance/retention/registration-blocks/registration-block.repository.js';
import {
  ONE_YEAR_DAYS,
  RETENTION_DAY_MS,
} from '#compliance/retention/catalogue/retention-periods.js';

const LONGEST_BLOCK_MS = REGISTRATION_BLOCK_MAX_YEARS * ONE_YEAR_DAYS * RETENTION_DAY_MS;

/**
 * The privacy policy revision that announces the block applies from this time. A member who withdrew before it gets no
 * block by any path.
 */
export const REGISTRATION_BLOCK_EFFECTIVE_AT = new Date('2026-12-24T00:00:00+09:00');

export function mayCreateRegistrationBlock(input: { deletedAt: Date; effectiveAt: Date }): boolean {
  return input.deletedAt.getTime() >= input.effectiveAt.getTime();
}

export interface SanctionInForce {
  id: string;
  kind: 'SUSPENSION' | 'PERMANENT_BAN';
  /** null: a permanent ban, or a suspension without an end. */
  endsAt: Date | null;
}

/**
 * Until when the email of a withdrawing member cannot open a new account (incident-enforcement.md IE-R5): a permanent ban
 * and an open report block it for three years after the withdrawal, a suspension until it ends. No block is longer than
 * the three years.
 */
export function resolveRegistrationBlock(input: {
  deletedAt: Date;
  reportOpen: boolean;
  sanctions: readonly SanctionInForce[];
}): RegistrationBlock | null {
  const latest = new Date(input.deletedAt.getTime() + LONGEST_BLOCK_MS);
  const ban = input.sanctions.find((sanction) => sanction.kind === 'PERMANENT_BAN');
  if (ban) {
    return { reason: 'PERMANENT_BAN', sanctionId: ban.id, blockedUntil: latest };
  }
  if (input.reportOpen) {
    return { reason: 'PENDING_DECISION', sanctionId: null, blockedUntil: latest };
  }

  const end = (sanction: SanctionInForce) =>
    Math.min(sanction.endsAt?.getTime() ?? latest.getTime(), latest.getTime());
  const [suspension] = [...input.sanctions].sort((left, right) => end(right) - end(left));
  return suspension
    ? {
        reason: 'SUSPENSION',
        sanctionId: suspension.id,
        blockedUntil: new Date(end(suspension)),
      }
    : null;
}
