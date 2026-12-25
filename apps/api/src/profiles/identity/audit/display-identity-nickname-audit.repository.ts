import type { Prisma } from '@repo/database/client';
import type {
  DisplayIdentityNicknameChangeActorType,
  DisplayIdentityNicknameChangeReason,
  DisplayIdentityNicknameChangeSource,
} from '@repo/database/enums';
import type { PrismaService } from '../../../platform/database/prisma.service.js';

type DisplayIdentityNicknameAuditClient =
  | Pick<PrismaService, 'userDisplayIdentityNicknameChangeEvent'>
  | Pick<Prisma.TransactionClient, 'userDisplayIdentityNicknameChangeEvent'>;

export interface RecordDisplayIdentityNicknameChangeAuditInput {
  userId: string;
  retainedIdentityId?: string | null;
  source: DisplayIdentityNicknameChangeSource;
  reason: DisplayIdentityNicknameChangeReason;
  actorType: DisplayIdentityNicknameChangeActorType;
  actorId?: string | null;
  previousNickname: string;
  previousNicknameNormalized: string;
  nextNickname: string;
  nextNicknameNormalized: string;
  seasonId?: string | null;
  participantId?: string | null;
  seasonProfileSnapshotUpdated?: boolean;
  changedAt: Date;
}

export async function recordDisplayIdentityNicknameChangeAuditTx(
  client: DisplayIdentityNicknameAuditClient,
  input: RecordDisplayIdentityNicknameChangeAuditInput,
) {
  return client.userDisplayIdentityNicknameChangeEvent.create({
    data: {
      userId: input.userId,
      retainedIdentityId: input.retainedIdentityId ?? null,
      source: input.source,
      reason: input.reason,
      actorType: input.actorType,
      actorId: input.actorId ?? null,
      previousNickname: input.previousNickname,
      previousNicknameNormalized: input.previousNicknameNormalized,
      nextNickname: input.nextNickname,
      nextNicknameNormalized: input.nextNicknameNormalized,
      seasonId: input.seasonId ?? null,
      participantId: input.participantId ?? null,
      seasonProfileSnapshotUpdated: input.seasonProfileSnapshotUpdated ?? false,
      changedAt: input.changedAt,
    },
    select: { id: true },
  });
}

/** The measures under which an operator replaced this nickname of the member. */
export async function findNicknameReplacementMeasureIds(
  client: DisplayIdentityNicknameAuditClient,
  { userId, normalized }: { readonly userId: string; readonly normalized: string },
): Promise<string[]> {
  const changes = await client.userDisplayIdentityNicknameChangeEvent.findMany({
    where: {
      userId,
      previousNicknameNormalized: normalized,
      contentMeasureId: { not: null },
    },
    select: { contentMeasureId: true },
  });
  return changes.flatMap(({ contentMeasureId }) => contentMeasureId ?? []);
}
