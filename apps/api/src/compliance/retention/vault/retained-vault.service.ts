import type { Prisma } from '@repo/database/client';
import type {
  RetainedVaultObjectTarget,
  RetainedVaultSubjectRole,
  RetentionCaseReason,
} from '@repo/database/enums';
import {
  placeRetentionHoldTx,
  retainedPayloadDigest,
  sealRetentionEnvelope,
  type RetentionIdentityHmacKey,
} from '@repo/retention-data-access';
import {
  loadAddedIdentityHoldsTx,
  type AddedIdentityHold,
} from '../retained-identities/retained-identity-hold.query.js';
import {
  readRetentionIdentityHmacKey,
  resolveRetentionVaultSealKey,
  type RetentionVaultKeyPurpose,
  type RetentionVaultSealKeyring,
} from '../config/retention-keys.js';

export interface RetainedVaultOwnerOptions {
  keyring?: RetentionVaultSealKeyring;
  identityHmacKey?: RetentionIdentityHmacKey;
}

export interface RetainVaultPayloadInput<TPayload> {
  target: RetainedVaultObjectTarget;
  sourceTable: string;
  sourceId: string;
  archiveJobId?: string | null;
  subjectUserId?: string | null;
  subjectRetainedIdentityId?: string | null;
  subjectParticipantId?: string | null;
  subjectRole: RetainedVaultSubjectRole;
  keyPurpose: RetentionVaultKeyPurpose;
  payloadSchemaVersion: number;
  plaintext: TPayload;
  aad: string;
  retainedAt: Date;
  metadata?: Record<string, unknown> | null;
  /** Every vault object is held by a retention case; disposeAfter follows its holds. */
  retentionCaseId: string;
  holdReason: RetentionCaseReason;
  /** null: no end until the hold is released. */
  holdUntil: Date | null;
  /** The added holds of the anchor, when the caller read them in this transaction for many objects. */
  addedIdentityHolds?: readonly AddedIdentityHold[];
}

export interface RetainVaultPayloadResult {
  id: string;
  created: boolean;
}

/**
 * Seals the payload with the purpose's public key (envelope schema version 2) and holds the object. The user API keeps
 * no private key, so it cannot open what it stored; the backoffice opens it (data-retention.md DR-R24). An object of a
 * withdrawn member also takes over the added holds of the identity anchor.
 */
export async function retainVaultPayloadTx<TPayload>(
  tx: Prisma.TransactionClient,
  input: RetainVaultPayloadInput<TPayload>,
  options: RetainedVaultOwnerOptions = {},
): Promise<RetainVaultPayloadResult> {
  const existing = await tx.retainedVaultObject.findFirst({
    where: {
      target: input.target,
      sourceId: input.sourceId,
      subjectRole: input.subjectRole,
    },
    select: { id: true },
  });

  if (existing) {
    await holdVaultObject(tx, existing.id, input);
    return { id: existing.id, created: false };
  }

  const sealKey = resolveRetentionVaultSealKey(options.keyring, input.keyPurpose);
  if (!sealKey) {
    throw new Error(`[retained-vault-owner] ${input.keyPurpose} key unavailable`);
  }

  const envelope = sealRetentionEnvelope({
    sealKey,
    plaintext: input.plaintext,
    aad: Buffer.from(input.aad),
  });
  const created = await tx.retainedVaultObject.create({
    data: {
      target: input.target,
      sourceTable: input.sourceTable,
      sourceId: input.sourceId,
      archiveJobId: input.archiveJobId ?? undefined,
      subjectUserId: input.subjectUserId ?? undefined,
      subjectRetainedIdentityId: input.subjectRetainedIdentityId ?? undefined,
      subjectParticipantId: input.subjectParticipantId ?? undefined,
      subjectRole: input.subjectRole,
      payloadSchemaVersion: input.payloadSchemaVersion,
      encryptedPayload: envelope as unknown as Prisma.InputJsonValue,
      payloadDigest: retainedPayloadDigest(
        options.identityHmacKey ?? readRetentionIdentityHmacKey(),
        input.plaintext,
      ),
      keyPurpose: input.keyPurpose,
      keyVersion: sealKey.keyVersion,
      aad: input.aad,
      retainedAt: input.retainedAt,
      metadata: input.metadata ? (input.metadata as Prisma.InputJsonValue) : undefined,
    },
    select: { id: true },
  });

  await holdVaultObject(tx, created.id, input);
  return { id: created.id, created: true };
}

/**
 * Places the hold of the archive and every added hold of the anchor, under the case that added it: a release ends the
 * hold of the anchor and of its objects together, whenever the object was archived.
 */
async function holdVaultObject<TPayload>(
  tx: Prisma.TransactionClient,
  retainedVaultObjectId: string,
  input: RetainVaultPayloadInput<TPayload>,
) {
  const added = input.subjectRetainedIdentityId
    ? (input.addedIdentityHolds ??
      (await loadAddedIdentityHoldsTx(tx, input.subjectRetainedIdentityId)))
    : [];
  for (const { retentionCaseId, holdReason, holdUntil } of [input, ...added]) {
    await placeRetentionHoldTx(tx, {
      subject: { kind: 'retained-vault-object', id: retainedVaultObjectId },
      retentionCaseId,
      holdReason,
      holdUntil,
    });
  }
}
