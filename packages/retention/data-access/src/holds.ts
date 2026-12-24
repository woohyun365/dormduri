import type { Prisma } from '@repo/database/client';
import type { RetentionCaseReason } from '@repo/database/enums';
import { lockRetainedIdentityRow, lockRetainedVaultObjectRow } from '@repo/database/sql';

/** The retention policy a case was opened under; both APIs write it on the cases they open. */
export const RETENTION_POLICY_VERSION = 'rrpd-v1';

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

export interface ReleaseRetentionHoldInput {
  readonly subject: RetentionHoldSubject;
  readonly retentionCaseId: string;
  /** A fixed reason code (no free text); the caller's approval and audit hold who and why. */
  readonly releaseReason: string;
  readonly releasedAt: Date;
}

export interface ReleaseRetentionHoldResult {
  /** false: the hold was already released and is left as it is. */
  readonly released: boolean;
}

const RELEASE_REASON_PATTERN = /^[A-Z][A-Z0-9_]{0,63}$/u;

/**
 * The one place that writes a retention hold. It locks the held row first, so the disposal statement either skips
 * the row or has already deleted it (then this throws and the caller's transaction rolls back). A hold only grows:
 * placing it again keeps the later end, and no end beats any end. The held row's disposeAfter is rewritten from all
 * unreleased holds in the same transaction.
 */
export async function placeRetentionHoldTx(
  tx: Prisma.TransactionClient,
  input: PlaceRetentionHoldInput,
): Promise<void> {
  const store = holdStore(tx, input.subject);
  await store.lock();
  const existing = await store.findHold(input.retentionCaseId);
  const holdUntil = keptHoldUntil(existing, input.holdUntil);
  await store.upsertHold(input.retentionCaseId, {
    holdReason: input.holdReason,
    holdUntil,
  });
  const holds = await store.unreleasedHoldUntils();
  await store.writeDisposeAfter(resolveDisposeAfter(withPlacedHold(holds, holdUntil)));
}

/**
 * Releases one case's hold on a row. It locks the row like placing a hold, writes the release time and reason, and
 * rewrites disposeAfter from the holds left (the release time when none is left, so the disposal sweep takes the
 * row on its next run). Releasing a released hold changes nothing; a missing hold throws.
 */
export async function releaseRetentionHoldTx(
  tx: Prisma.TransactionClient,
  input: ReleaseRetentionHoldInput,
): Promise<ReleaseRetentionHoldResult> {
  if (!RELEASE_REASON_PATTERN.test(input.releaseReason)) {
    throw new Error('[retention-hold] release reason must be an upper snake case code');
  }
  const store = holdStore(tx, input.subject);
  await store.lock();
  const existing = await store.findHold(input.retentionCaseId);
  if (!existing) {
    throw new Error('[retention-hold] hold not found');
  }
  if (existing.releasedAt !== null) {
    return { released: false };
  }
  await store.releaseHold(input.retentionCaseId, input.releasedAt, input.releaseReason);
  const holds = await store.unreleasedHoldUntils();
  const [first, ...rest] = holds;
  await store.writeDisposeAfter(
    first === undefined ? input.releasedAt : resolveDisposeAfter([first, ...rest]),
  );
  return { released: true };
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

interface HoldRow {
  holdUntil: Date | null;
  releasedAt: Date | null;
}

interface HoldStore {
  lock(): Promise<void>;
  findHold(retentionCaseId: string): Promise<HoldRow | null>;
  upsertHold(
    retentionCaseId: string,
    data: { holdReason: RetentionCaseReason; holdUntil: Date | null },
  ): Promise<unknown>;
  releaseHold(retentionCaseId: string, releasedAt: Date, releaseReason: string): Promise<unknown>;
  unreleasedHoldUntils(): Promise<(Date | null)[]>;
  writeDisposeAfter(disposeAfter: Date | null): Promise<unknown>;
}

function holdStore(tx: Prisma.TransactionClient, subject: RetentionHoldSubject): HoldStore {
  return subject.kind === 'retained-identity'
    ? retainedIdentityHoldStore(tx, subject.id)
    : retainedVaultObjectHoldStore(tx, subject.id);
}

function retainedIdentityHoldStore(
  tx: Prisma.TransactionClient,
  retainedIdentityId: string,
): HoldStore {
  const key = (retentionCaseId: string) => ({
    retainedIdentityId_retentionCaseId: { retainedIdentityId, retentionCaseId },
  });
  return {
    async lock() {
      const locked = await tx.$queryRawTyped(lockRetainedIdentityRow(retainedIdentityId));
      if (locked.length === 0) {
        throw new Error('[retention-hold] retained identity not found');
      }
    },
    findHold: (retentionCaseId) =>
      tx.retainedIdentityHold.findUnique({
        where: key(retentionCaseId),
        select: { holdUntil: true, releasedAt: true },
      }),
    upsertHold: (retentionCaseId, data) =>
      tx.retainedIdentityHold.upsert({
        where: key(retentionCaseId),
        update: { ...data, releasedAt: null, releaseReason: null },
        create: { retainedIdentityId, retentionCaseId, ...data },
      }),
    releaseHold: (retentionCaseId, releasedAt, releaseReason) =>
      tx.retainedIdentityHold.update({
        where: key(retentionCaseId),
        data: { releasedAt, releaseReason },
      }),
    unreleasedHoldUntils: async () =>
      (
        await tx.retainedIdentityHold.findMany({
          where: { retainedIdentityId, releasedAt: null },
          select: { holdUntil: true },
        })
      ).map((hold) => hold.holdUntil),
    writeDisposeAfter: (disposeAfter) =>
      tx.retainedIdentity.update({ where: { id: retainedIdentityId }, data: { disposeAfter } }),
  };
}

function retainedVaultObjectHoldStore(
  tx: Prisma.TransactionClient,
  retainedVaultObjectId: string,
): HoldStore {
  const key = (retentionCaseId: string) => ({
    retainedVaultObjectId_retentionCaseId: { retainedVaultObjectId, retentionCaseId },
  });
  return {
    async lock() {
      const locked = await tx.$queryRawTyped(lockRetainedVaultObjectRow(retainedVaultObjectId));
      if (locked.length === 0) {
        throw new Error('[retention-hold] retained vault object not found');
      }
    },
    findHold: (retentionCaseId) =>
      tx.retainedVaultObjectHold.findUnique({
        where: key(retentionCaseId),
        select: { holdUntil: true, releasedAt: true },
      }),
    upsertHold: (retentionCaseId, data) =>
      tx.retainedVaultObjectHold.upsert({
        where: key(retentionCaseId),
        update: { ...data, releasedAt: null, releaseReason: null },
        create: { retainedVaultObjectId, retentionCaseId, ...data },
      }),
    releaseHold: (retentionCaseId, releasedAt, releaseReason) =>
      tx.retainedVaultObjectHold.update({
        where: key(retentionCaseId),
        data: { releasedAt, releaseReason },
      }),
    unreleasedHoldUntils: async () =>
      (
        await tx.retainedVaultObjectHold.findMany({
          where: { retainedVaultObjectId, releasedAt: null },
          select: { holdUntil: true },
        })
      ).map((hold) => hold.holdUntil),
    writeDisposeAfter: (disposeAfter) =>
      tx.retainedVaultObject.update({
        where: { id: retainedVaultObjectId },
        data: { disposeAfter },
      }),
  };
}

// A released hold is over, so placing it again starts from the requested end.
function keptHoldUntil(existing: HoldRow | null, requested: Date | null): Date | null {
  if (!existing || existing.releasedAt !== null) {
    return requested;
  }
  return extendHoldUntil(existing.holdUntil, requested);
}

// The hold just written is one of the unreleased holds; the tuple keeps that visible to the type.
function withPlacedHold(
  holds: readonly (Date | null)[],
  placed: Date | null,
): [Date | null, ...(Date | null)[]] {
  return [placed, ...holds];
}
