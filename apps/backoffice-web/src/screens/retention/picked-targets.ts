import {
  RETENTION_REQUEST_MAX_TARGETS,
  type RetainedVaultObjectTarget,
} from '@repo/shared/backoffice';

/** The targets marked in the result tables. They stay marked over another lookup, so one request can name them together. */
export type PickedTargets = {
  readonly identities: readonly string[];
  readonly vaultObjects: readonly {
    readonly id: string;
    readonly target: RetainedVaultObjectTarget;
  }[];
  /** When each marked target is disposed, as the lookup said; null while a hold without an end keeps it. */
  readonly disposeAfter: Readonly<Record<string, string | null>>;
};

export const NOTHING_PICKED: PickedTargets = { identities: [], vaultObjects: [], disposeAfter: {} };

/** How many of each kind, in the order they were first marked. */
export function pickedCounts(picked: PickedTargets['vaultObjects']) {
  const counts = new Map<RetainedVaultObjectTarget, number>();
  for (const { target } of picked) counts.set(target, (counts.get(target) ?? 0) + 1);
  return [...counts].map(([target, count]) => ({ target, count }));
}

/** The first disposal among the marked targets, or null when none has a deadline. */
export function earliestDisposal({ identities, vaultObjects, disposeAfter }: PickedTargets) {
  const times = [...identities, ...vaultObjects.map(({ id }) => id)]
    .map((id) => disposeAfter[id] ?? null)
    .filter((time) => time !== null);
  return times.sort((one, other) => Date.parse(one) - Date.parse(other))[0] ?? null;
}

/** Why the marked targets cannot go in one request, or null. */
export function refusal({ identities, vaultObjects }: PickedTargets): string | null {
  if (identities.length && vaultObjects.length) {
    return '한 요청에는 식별 정보와 보관 기록 가운데 하나만 담을 수 있습니다.';
  }
  if (identities.length + vaultObjects.length > RETENTION_REQUEST_MAX_TARGETS) {
    return `한 요청에는 대상을 ${RETENTION_REQUEST_MAX_TARGETS}건까지 담을 수 있습니다.`;
  }
  return null;
}
