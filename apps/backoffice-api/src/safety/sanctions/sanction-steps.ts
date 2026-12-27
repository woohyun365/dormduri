import { readEnforcementHistory } from '@repo/safety-data-access';
import {
  SANCTION_SEVERITIES,
  suggestSanctionStep,
  type SanctionHistory,
  type SanctionKind,
  type SanctionSeverity,
  type SanctionStepKind,
} from '@repo/safety-util';
import type { BackofficeTransaction } from '#platform/database/backoffice-prisma.js';
import { BackofficeApiError } from '#platform/http/api-error.js';
import { readEarlierAccounts } from './earlier-accounts.js';

export type SuggestedSteps = Record<SanctionSeverity, SanctionStepKind>;

/** What a step is suggested from, with the ids that `withoutSanction` takes one out by. */
export interface StepHistory extends SanctionHistory {
  readonly sanctions: readonly (SanctionHistory['sanctions'][number] & { readonly id: string })[];
}

/**
 * The member's own history with the measures of the accounts they had before, which count the same
 * (incident-enforcement.md IE-R10). Every step suggested or checked goes through here.
 */
export async function withEarlierAccounts(
  tx: BackofficeTransaction,
  userId: string,
  own: StepHistory,
  now: Date,
): Promise<{ readonly history: StepHistory; readonly earlierMeasureCount: number }> {
  const earlier = await readEarlierAccounts(tx, userId, now);
  const sanctions = earlier.flatMap((account) => account.sanctions);
  const contentMeasures = earlier.flatMap((account) => account.contentMeasures);
  return {
    history: {
      sanctions: [...own.sanctions, ...sanctions],
      contentMeasures: [...own.contentMeasures, ...contentMeasures],
    },
    earlierMeasureCount: sanctions.length + contentMeasures.length,
  };
}

/** The next step of the ladder for each severity. */
export function suggestedSteps(history: SanctionHistory, now: Date): SuggestedSteps {
  return Object.fromEntries(
    SANCTION_SEVERITIES.map((severity) => [severity, suggestSanctionStep(severity, history, now)]),
  ) as SuggestedSteps;
}

/** A history without the sanction the operator is about to replace. */
export function withoutSanction(history: StepHistory, sanctionId: string): StepHistory {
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
  const own = await readEnforcementHistory(tx, userId, now);
  const { history } = await withEarlierAccounts(tx, userId, own, now);
  const counted =
    replacedSanctionId === undefined ? history : withoutSanction(history, replacedSanctionId);
  if (suggestSanctionStep(sanction.severity, counted, now) === sanction.kind) return null;
  if (sanction.stepOverrideReason === null) {
    throw new BackofficeApiError('conflict', 'a step other than the suggested one needs a reason');
  }
  return sanction.stepOverrideReason;
}
