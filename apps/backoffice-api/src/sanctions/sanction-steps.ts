import { readEnforcementHistory } from '@repo/safety-data-access';
import {
  SANCTION_SEVERITIES,
  suggestSanctionStep,
  type SanctionHistory,
  type SanctionKind,
  type SanctionSeverity,
  type SanctionStepKind,
} from '@repo/safety-util';
import type { BackofficeTransaction } from '../platform/database/backoffice-prisma.js';
import { BackofficeApiError } from '../platform/http/api-error.js';

export type SuggestedSteps = Record<SanctionSeverity, SanctionStepKind>;

/** The next step of the ladder for each severity. */
export function suggestedSteps(history: SanctionHistory, now: Date): SuggestedSteps {
  return Object.fromEntries(
    SANCTION_SEVERITIES.map((severity) => [severity, suggestSanctionStep(severity, history, now)]),
  ) as SuggestedSteps;
}

/** A history without the sanction the operator is about to replace. */
export function withoutSanction<
  Sanction extends { readonly id: string },
  History extends { readonly sanctions: readonly Sanction[] },
>(history: History, sanctionId: string): History {
  return { ...history, sanctions: history.sanctions.filter(({ id }) => id !== sanctionId) };
}

/** A suspension or a permanent ban: the account itself is restricted, so the operator re-authenticates first. */
export function restrictsAccount({ kind }: { readonly kind: SanctionKind }): boolean {
  return kind === 'SUSPENSION' || kind === 'PERMANENT_BAN';
}

/** The reason of a step other than the suggested one. The suggested step needs none and keeps none. */
export async function checkedOverrideReason(
  tx: BackofficeTransaction,
  userId: string,
  sanction: {
    readonly kind: SanctionStepKind;
    readonly severity: SanctionSeverity;
    readonly stepOverrideReason: string | null;
  },
  { now, replacedSanctionId }: { readonly now: Date; readonly replacedSanctionId?: string },
): Promise<string | null> {
  const history = await readEnforcementHistory(tx, userId, now);
  const counted =
    replacedSanctionId === undefined ? history : withoutSanction(history, replacedSanctionId);
  if (suggestSanctionStep(sanction.severity, counted, now) === sanction.kind) return null;
  if (sanction.stepOverrideReason === null) {
    throw new BackofficeApiError('conflict', 'a step other than the suggested one needs a reason');
  }
  return sanction.stepOverrideReason;
}
