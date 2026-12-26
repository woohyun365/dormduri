import { DEIDENTIFIED_USER_DISPLAY_NAME } from '../../privacy/deidentification/deidentified-display.policy.js';
import { Prisma } from '@repo/database/client';
import {
  placeRetentionHoldTx,
  RETAINED_IDENTIFIER_AAD,
  retainedAnonymizedActorKey,
  retainedEmailHash,
  sealRetentionEnvelope,
  type RetainedIdentifierPayload,
  type RetentionSealKey,
} from '@repo/retention-data-access';
import {
  readRetainedIdentitySealKey,
  readRetentionIdentityHmacKey,
} from '../config/retention-keys.js';
import { ensureRetentionCaseTx } from '../vault/retention-case.repository.js';
import type { AccountIdentifierSourcePort } from './account-identifier-source.port.js';
import { validateRetainedIdentityMetadata } from './retained-identity-metadata.validator.js';
import { resolveRetainedIdentityDecision } from './retained-identity-decision.policy.js';
import type {
  RetainedIdentityOwnerOptions,
  RetainedIdentitySnapshotInput,
} from './retained-identity.types.js';

export async function createRetainedIdentitySnapshotTx(
  tx: Prisma.TransactionClient,
  accountIdentifiers: AccountIdentifierSourcePort,
  input: RetainedIdentitySnapshotInput,
  options: RetainedIdentityOwnerOptions = {},
) {
  const metadata = validateRetainedIdentityMetadata(input.metadata);
  const decision = resolveRetainedIdentityDecision(input);
  const user = await accountIdentifiers.findAccountIdentifiers(tx, input.userId);
  const hmacKey = options.identityHmacKey ?? readRetentionIdentityHmacKey();

  if (!user) {
    throw new Error('[retained-identity-owner] user not found');
  }

  // A withdrawn account without its anchor had the anchor disposed; it is not made again.
  if (user.deletedAt) {
    const existingIdentity = await tx.retainedIdentity.findFirst({
      where: {
        OR: [
          { originalUserId: user.id },
          { anonymizedActorKey: retainedAnonymizedActorKey(hmacKey, user.id, user.deletedAt) },
        ],
      },
      select: {
        id: true,
        originalUserId: true,
      },
    });

    if (!existingIdentity || existingIdentity.originalUserId !== user.id) {
      throw new Error('[retained-identity-owner] retained identity anchor disposed');
    }
  }

  const encryptedIdentifierData = resolveEncryptedIdentifierData(
    {
      schemaVersion: 1,
      originalUserId: user.id,
      email: user.email,
      emailNormalized: user.emailNormalized,
    },
    options.identifierSealKey === undefined
      ? readRetainedIdentitySealKey()
      : options.identifierSealKey,
  );

  const retainedIdentity = await tx.retainedIdentity.upsert({
    where: { originalUserId: user.id },
    update: {
      displayLabel: DEIDENTIFIED_USER_DISPLAY_NAME,
      deletedAt: input.deletedAt,
      emailHash: retainedEmailHash(hmacKey, user.emailNormalized),
      ...encryptedIdentifierData,
      metadata: (metadata ?? undefined) as Prisma.InputJsonValue | undefined,
    },
    create: {
      originalUserId: user.id,
      anonymizedActorKey: retainedAnonymizedActorKey(hmacKey, user.id, input.deletedAt),
      displayLabel: DEIDENTIFIED_USER_DISPLAY_NAME,
      deletedAt: input.deletedAt,
      emailHash: retainedEmailHash(hmacKey, user.emailNormalized),
      ...encryptedIdentifierData,
      metadata: (metadata ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });

  const retentionCase = await ensureRetentionCaseTx(tx, {
    reason: decision.retentionCaseReason,
    triggerUserId: user.id,
    triggerRetainedIdentityId: retainedIdentity.id,
    sourceTable: 'RetainedIdentity',
    sourceId: retainedIdentity.id,
    retentionHoldUntil: decision.holdUntil,
    legalHoldReason: decision.legalHoldReason,
    metadata: metadata ? { retainedIdentityMetadata: metadata } : null,
  });

  await placeRetentionHoldTx(tx, {
    subject: { kind: 'retained-identity', id: retainedIdentity.id },
    retentionCaseId: retentionCase.id,
    holdReason: decision.retentionCaseReason,
    holdUntil: decision.holdUntil,
  });

  return {
    ...retainedIdentity,
    retentionCaseReason: decision.retentionCaseReason,
    retentionHoldUntil: decision.holdUntil,
    legalHoldReason: decision.legalHoldReason,
  };
}

function resolveEncryptedIdentifierData(
  plaintext: RetainedIdentifierPayload,
  sealKey: RetentionSealKey | null,
) {
  if (!sealKey) {
    return {};
  }

  return {
    encryptedIdentifierPayload: sealRetentionEnvelope({
      sealKey,
      plaintext,
      aad: Buffer.from(RETAINED_IDENTIFIER_AAD),
    }) as unknown as Prisma.InputJsonValue,
    identifierKeyVersion: sealKey.keyVersion,
  };
}
