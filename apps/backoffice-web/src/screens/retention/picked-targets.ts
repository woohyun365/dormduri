import type { RetainedVaultObjectTarget } from '@repo/shared/backoffice';

/** The targets marked in the result tables. They stay marked over another lookup, so one request can name them together. */
export type PickedTargets = {
  readonly identities: readonly string[];
  readonly vaultObjects: readonly {
    readonly id: string;
    readonly target: RetainedVaultObjectTarget;
  }[];
};

/** How many of each kind, in the order they were first marked. */
export function pickedCounts(picked: PickedTargets['vaultObjects']) {
  const counts = new Map<RetainedVaultObjectTarget, number>();
  for (const { target } of picked) counts.set(target, (counts.get(target) ?? 0) + 1);
  return [...counts].map(([target, count]) => ({ target, count }));
}
