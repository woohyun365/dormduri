import type { Prisma } from '@repo/database/client';

export type NicknameSnapshotClient = Pick<
  Prisma.TransactionClient,
  | 'seasonParticipant'
  | 'seasonParticipantProfile'
  | 'seasonParticipantProfileHistory'
  | 'seasonMatchHistoryEntry'
>;

/** A nickname as shown and as compared, the two columns of a season profile. */
export interface SnapshotNickname {
  readonly nickname: string;
  readonly normalized: string;
}

interface SnapshotChange {
  readonly userId: string;
  readonly from: SnapshotNickname;
  readonly to: SnapshotNickname;
  /** Database time of the caller's transaction. */
  readonly now: Date;
}

interface Participation {
  readonly id: string;
  readonly seasonId: string;
  readonly season: { readonly seasonEndDate: Date };
}

/**
 * Replaces a nickname in the copies the seasons keep: the member's season profiles, the history of those profiles and the
 * match history of members who had this member as the other side. A season profile otherwise keeps the nickname of the
 * registration (docs/policies/profile-model.md PM-R13); only an operator replacing a nickname changes it. A copy with
 * another nickname never showed this one and stays. True when a copy changed.
 */
export async function replaceNicknameSnapshots(
  tx: NicknameSnapshotClient,
  change: SnapshotChange,
): Promise<boolean> {
  return writeSnapshots(tx, await readParticipations(tx, change.userId), change);
}

/**
 * Puts the original nickname back into the copies that hold the temporary one. While another member uses the original
 * nickname, the copies of a season that has not ended keep the temporary one, and so do those of an ended season another
 * member took part in with it: one season never shows two members with one nickname.
 */
export async function restoreNicknameSnapshots(
  tx: NicknameSnapshotClient,
  { originalTaken, ...change }: SnapshotChange & { readonly originalTaken: boolean },
): Promise<boolean> {
  const participations = await readParticipations(tx, change.userId);
  const restorable = originalTaken
    ? await withoutSecondHolder(tx, participations, change)
    : participations;
  return writeSnapshots(tx, restorable, change);
}

function readParticipations(tx: NicknameSnapshotClient, userId: string): Promise<Participation[]> {
  return tx.seasonParticipant.findMany({
    where: { userId },
    orderBy: { id: 'asc' },
    select: { id: true, seasonId: true, season: { select: { seasonEndDate: true } } },
  });
}

async function withoutSecondHolder(
  tx: NicknameSnapshotClient,
  participations: readonly Participation[],
  { userId, to, now }: SnapshotChange,
): Promise<Participation[]> {
  const today = koreaDate(now);
  const ended = participations.filter(({ season }) => season.seasonEndDate < today);
  const seasonId = { in: ended.map((participation) => participation.seasonId) };
  const holders = await tx.seasonParticipant.findMany({
    where: {
      userId: { not: userId },
      seasonId,
      profile: { nicknameNormalizedSnapshot: to.normalized },
    },
    select: { seasonId: true },
  });
  const formerHolders = await tx.seasonParticipantProfileHistory.findMany({
    where: {
      participantId: { notIn: ended.map(({ id }) => id) },
      seasonId,
      nicknameNormalizedSnapshot: to.normalized,
    },
    select: { seasonId: true },
  });
  const held = new Set([...holders, ...formerHolders].map((holder) => holder.seasonId));
  return ended.filter((participation) => !held.has(participation.seasonId));
}

async function writeSnapshots(
  tx: NicknameSnapshotClient,
  participations: readonly Participation[],
  { from, to, now }: SnapshotChange,
): Promise<boolean> {
  if (participations.length === 0) return false;
  const ids = participations.map(({ id }) => id);
  const held = { participantId: { in: ids }, nicknameNormalizedSnapshot: from.normalized };
  const written = { nicknameSnapshot: to.nickname, nicknameNormalizedSnapshot: to.normalized };
  const profiles = await tx.seasonParticipantProfile.updateMany({
    where: held,
    data: { ...written, updatedAt: now },
  });
  const histories = await tx.seasonParticipantProfileHistory.updateMany({
    where: held,
    data: written,
  });
  const entries = await tx.seasonMatchHistoryEntry.updateMany({
    where: {
      counterpartParticipantId: { in: ids },
      // The entry copies the nickname as shown, so the letters may differ in case only.
      counterpartNicknameSnapshot: { equals: from.nickname, mode: 'insensitive' },
    },
    data: { counterpartNicknameSnapshot: to.nickname, updatedAt: now },
  });
  return profiles.count + histories.count + entries.count > 0;
}

const DAY_MS = 24 * 60 * 60 * 1_000;
// Korea has no daylight saving time.
const KOREA_OFFSET_MS = 9 * 60 * 60 * 1_000;

/** The Korea date of an instant as a date column compares it. A season is over the day after its last day. */
function koreaDate(now: Date): Date {
  const koreaTime = now.getTime() + KOREA_OFFSET_MS;
  return new Date(koreaTime - (koreaTime % DAY_MS));
}
