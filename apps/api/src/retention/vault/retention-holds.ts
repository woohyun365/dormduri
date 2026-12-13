import type { Prisma } from '@repo/database/client';
import type { RetentionCaseReason } from '@repo/database/enums';
import { lockRetainedIdentityRow, lockRetainedVaultObjectRow } from '@repo/database/sql';

export type RetentionHoldSubject =
  | { readonly kind: 'retained-identity'; readonly id: string }
  | { readonly kind: 'retained-vault-object'; readonly id: string };

export interface PlaceRetentionHoldInput {
  readonly subject: RetentionHoldSubject;
  readonly retentionCaseId: string;
  readonly holdReason: RetentionCaseReason;
  /** null: the hold has no end until it is released. */
  readonly holdUntil: Date | null;
}

/**
 * The one place that writes a retention hold. It locks the held row first, so the
 * disposal statement either skips the row or has already deleted it (then this throws and the caller's
 * transaction rolls back). A hold only grows: placing it again keeps the later end, and no end beats any end.
 * The held row's disposeAfter is rewritten from all unreleased holds in the same transaction.
 */
export async function placeRetentionHoldTx(
  tx: Prisma.TransactionClient,
  input: PlaceRetentionHoldInput,
): Promise<void> {
  if (input.subject.kind === 'retained-identity') {
    await placeRetainedIdentityHold(tx, input.subject.id, input);
    return;
  }
  await placeRetainedVaultObjectHold(tx, input.subject.id, input);
}

/** Latest end of the unreleased holds; null while any of them has no end. */
export function resolveDisposeAfter(
  holdUntils: readonly [Date | null, ...(Date | null)[]],
): Date | null {
  let latest: Date | null = null;
  for (const holdUntil of holdUntils) {
    if (holdUntil === null) {
      return null;
    }
    if (latest === null || holdUntil.getTime() > latest.getTime()) {
      latest = holdUntil;
    }
  }
  return latest;
}

/** The end a hold keeps when it is placed again: the later one, and no end beats any end. */
export function extendHoldUntil(current: Date | null, requested: Date | null): Date | null {
  if (current === null || requested === null) {
    return null;
  }
  return current.getTime() >= requested.getTime() ? current : requested;
}

async function placeRetainedIdentityHold(
  tx: Prisma.TransactionClient,
  retainedIdentityId: string,
  input: PlaceRetentionHoldInput,
) {
  const locked = await tx.$queryRawTyped(lockRetainedIdentityRow(retainedIdentityId));
  if (locked.length === 0) {
    throw new Error('[retention-hold] retained identity not found');
  }
  const key = { retainedIdentityId, retentionCaseId: input.retentionCaseId };
  const existing = await tx.retainedIdentityHold.findUnique({
    where: { retainedIdentityId_retentionCaseId: key },
    select: { holdUntil: true, releasedAt: true },
  });
  const holdUntil = keptHoldUntil(existing, input.holdUntil);
  await tx.retainedIdentityHold.upsert({
    where: { retainedIdentityId_retentionCaseId: key },
    update: { holdReason: input.holdReason, holdUntil, releasedAt: null, releaseReason: null },
    create: { ...key, holdReason: input.holdReason, holdUntil },
  });
  const holds = await tx.retainedIdentityHold.findMany({
    where: { retainedIdentityId, releasedAt: null },
    select: { holdUntil: true },
  });
  await tx.retainedIdentity.update({
    where: { id: retainedIdentityId },
    data: { disposeAfter: resolveDisposeAfter(withPlacedHold(holds, holdUntil)) },
  });
}

async function placeRetainedVaultObjectHold(
  tx: Prisma.TransactionClient,
  retainedVaultObjectId: string,
  input: PlaceRetentionHoldInput,
) {
  const locked = await tx.$queryRawTyped(lockRetainedVaultObjectRow(retainedVaultObjectId));
  if (locked.length === 0) {
    throw new Error('[retention-hold] retained vault object not found');
  }
  const key = { retainedVaultObjectId, retentionCaseId: input.retentionCaseId };
  const existing = await tx.retainedVaultObjectHold.findUnique({
    where: { retainedVaultObjectId_retentionCaseId: key },
    select: { holdUntil: true, releasedAt: true },
  });
  const holdUntil = keptHoldUntil(existing, input.holdUntil);
  await tx.retainedVaultObjectHold.upsert({
    where: { retainedVaultObjectId_retentionCaseId: key },
    update: { holdReason: input.holdReason, holdUntil, releasedAt: null, releaseReason: null },
    create: { ...key, holdReason: input.holdReason, holdUntil },
  });
  const holds = await tx.retainedVaultObjectHold.findMany({
    where: { retainedVaultObjectId, releasedAt: null },
    select: { holdUntil: true },
  });
  await tx.retainedVaultObject.update({
    where: { id: retainedVaultObjectId },
    data: { disposeAfter: resolveDisposeAfter(withPlacedHold(holds, holdUntil)) },
  });
}

// A released hold is over, so placing it again starts from the requested end.
function keptHoldUntil(
  existing: { holdUntil: Date | null; releasedAt: Date | null } | null,
  requested: Date | null,
): Date | null {
  if (!existing || existing.releasedAt !== null) {
    return requested;
  }
  return extendHoldUntil(existing.holdUntil, requested);
}

// The hold just written is one of the unreleased holds; the tuple keeps that visible to the type.
function withPlacedHold(
  holds: readonly { holdUntil: Date | null }[],
  placed: Date | null,
): [Date | null, ...(Date | null)[]] {
  return [placed, ...holds.map((hold) => hold.holdUntil)];
}
