import type {
  ModerationMatchMode,
  ModerationTermCategory,
  NicknameReviewStatus,
  Prisma,
} from '@repo/database/client';
import { openNicknameReviewItems } from '@repo/database/sql';
import {
  findNicknameTerms,
  type ModerationTermEntry,
  type ModerationTermsByCategory,
} from '@repo/moderation-util';

export type NicknameReviewClient = Pick<
  Prisma.TransactionClient,
  'moderationTerm' | 'nicknameReviewItem'
>;

/** Ids one model query names; well below the bind parameter limit of PostgreSQL. */
const BATCH_SIZE = 5_000;

/** A term that judges nicknames, with the row it comes from. */
export interface NicknameTerm extends ModerationTermEntry {
  readonly id: string;
  readonly category: ModerationTermCategory;
  readonly matchMode: ModerationMatchMode;
}

/** The word list a check judges every nickname with. Two reads of the same list have the same `version`. */
export interface NicknameTermList {
  readonly terms: ModerationTermsByCategory<NicknameTerm>;
  readonly version: string;
}

/** A member's nickname as a check or an operator judges it. */
export interface JudgedNickname {
  readonly userId: string;
  readonly nickname: string;
  /** `updatedAt` of the member's display identity row, which every change of the nickname moves. */
  readonly identityUpdatedAt: Date;
  /** A synthetic account carries a reserved word on purpose, as it was made. */
  readonly synthetic: boolean;
}

export async function readNicknameTermList(
  client: Pick<NicknameReviewClient, 'moderationTerm'>,
): Promise<NicknameTermList> {
  const rows = await client.moderationTerm.findMany({
    where: { isActive: true, surface: { in: ['ALL', 'NICKNAME'] } },
    orderBy: { id: 'asc' },
    select: { id: true, normalizedTerm: true, category: true, matchMode: true, surface: true },
  });
  const entries = rows.map(({ id, normalizedTerm, category, matchMode }) => ({
    id,
    term: normalizedTerm,
    normalizedTerm,
    category,
    matchMode,
  }));
  return {
    terms: {
      blocked: entries.filter(({ category }) => category === 'BLOCKED_TEXT'),
      reserved: entries.filter(({ category }) => category === 'RESERVED_NICKNAME'),
    },
    version: JSON.stringify(
      rows.map((row) => [row.id, row.normalizedTerm, row.category, row.matchMode, row.surface]),
    ),
  };
}

/** The terms that find a nickname, by the rules sign-up and a member's own change use. */
export type NicknameJudge = (
  member: Pick<JudgedNickname, 'nickname' | 'synthetic'>,
) => readonly NicknameTerm[];

/** Judges with one word list and keeps each answer, so a check that reads a member twice judges the nickname once. */
export function nicknameJudge(list: NicknameTermList): NicknameJudge {
  const answers = {
    member: new Map<string, NicknameTerm[]>(),
    synthetic: new Map<string, NicknameTerm[]>(),
  };
  return (member) => {
    const known = member.synthetic ? answers.synthetic : answers.member;
    const terms = known.get(member.nickname) ?? termsFindingNickname(member, list);
    known.set(member.nickname, terms);
    return terms;
  };
}

/** The terms that find this nickname in the list. */
export function termsFindingNickname(
  member: Pick<JudgedNickname, 'nickname' | 'synthetic'>,
  list: NicknameTermList,
): NicknameTerm[] {
  return findNicknameTerms(member.nickname, list.terms, { allowReservedTerms: member.synthetic });
}

export async function findOpenNicknameReviewUserIds(
  tx: Pick<NicknameReviewClient, 'nicknameReviewItem'>,
): Promise<string[]> {
  const rows = await tx.nicknameReviewItem.findMany({
    where: { status: 'OPEN' },
    select: { userId: true },
  });
  return rows.map(({ userId }) => userId);
}

/**
 * Brings the open items in line with the nicknames given: opens one for each member an operator has to judge and closes
 * the others that are open as `CLEARED`. `members` holds at least every member the list finds and every member with an
 * open item. A member an operator found nothing wrong with is opened again only when the nickname changed since, or when
 * a word finds it that did not then; the word counts, not its row, mode, surface or category (community-safety.md).
 */
export async function reconcileNicknameReviews(
  tx: NicknameReviewClient & Pick<Prisma.TransactionClient, '$queryRawTyped'>,
  members: readonly JudgedNickname[],
  judge: NicknameJudge,
  openUserIds: readonly string[],
  now: Date,
): Promise<{ readonly openedCount: number; readonly clearedCount: number }> {
  const found = members.flatMap((member) => {
    const words = new Set(judge(member).map((term) => term.normalizedTerm));
    return words.size === 0 ? [] : [{ ...member, words }];
  });
  const dismissals = await readLatestDismissals(
    tx,
    found.map(({ userId }) => userId),
  );
  const toJudge = new Set(
    found
      .filter(({ userId, identityUpdatedAt, words }) => {
        const dismissal = dismissals.get(userId);
        return (
          dismissal === undefined ||
          dismissal.identityUpdatedAt?.getTime() !== identityUpdatedAt.getTime() ||
          [...words].some((word) => !dismissal.words.has(word))
        );
      })
      .map(({ userId }) => userId),
  );

  const alreadyOpen = new Set(openUserIds);
  const opened = [...toJudge].filter((userId) => !alreadyOpen.has(userId));
  const cleared = openUserIds.filter((userId) => !toJudge.has(userId));
  if (opened.length > 0) await tx.$queryRawTyped(openNicknameReviewItems(opened, now));
  for (const userIds of batches(cleared)) {
    await tx.nicknameReviewItem.updateMany({
      where: { userId: { in: userIds }, status: 'OPEN' },
      data: { status: 'CLEARED', closedAt: now, updatedAt: now },
    });
  }
  return { openedCount: opened.length, clearedCount: cleared.length };
}

/** What an operator last judged as nothing wrong, for each member that has such a judgment. */
async function readLatestDismissals(
  tx: NicknameReviewClient,
  userIds: readonly string[],
): Promise<
  Map<string, { readonly identityUpdatedAt: Date | null; readonly words: ReadonlySet<string> }>
> {
  const rows = [];
  for (const batch of batches(userIds)) {
    rows.push(
      ...(await tx.nicknameReviewItem.findMany({
        where: { userId: { in: batch }, status: 'DISMISSED' },
        orderBy: [{ closedAt: 'asc' }, { id: 'asc' }],
        select: { userId: true, dismissedIdentityUpdatedAt: true, dismissedTermIds: true },
      })),
    );
  }
  // The last row of a member wins.
  const latest = new Map(rows.map((row) => [row.userId, row]));
  const wordOf = new Map<string, string>();
  for (const ids of batches([
    ...new Set([...latest.values()].flatMap((row) => row.dismissedTermIds)),
  ])) {
    const terms = await tx.moderationTerm.findMany({
      where: { id: { in: ids } },
      select: { id: true, normalizedTerm: true },
    });
    for (const term of terms) wordOf.set(term.id, term.normalizedTerm);
  }
  return new Map(
    [...latest].map(([userId, row]) => [
      userId,
      {
        identityUpdatedAt: row.dismissedIdentityUpdatedAt,
        words: new Set(row.dismissedTermIds.flatMap((id) => wordOf.get(id) ?? [])),
      },
    ]),
  );
}

/** What a list row shows: never the nickname (operator-access.md OA-R12). */
const ITEM_SELECT = {
  id: true,
  userId: true,
  status: true,
  detectedAt: true,
  closedAt: true,
} as const satisfies Prisma.NicknameReviewItemSelect;

export type NicknameReviewRow = Prisma.NicknameReviewItemGetPayload<{ select: typeof ITEM_SELECT }>;

/** Newest found first. */
export function listNicknameReviews(
  client: Pick<NicknameReviewClient, 'nicknameReviewItem'>,
  status: NicknameReviewStatus,
  page: {
    readonly after: { readonly time: Date; readonly id: string } | null;
    readonly limit: number;
  },
): Promise<NicknameReviewRow[]> {
  const { after } = page;
  return client.nicknameReviewItem.findMany({
    where: {
      status,
      ...(after
        ? {
            detectedAt: { lte: after.time },
            OR: [
              { detectedAt: { lt: after.time } },
              { detectedAt: after.time, id: { lt: after.id } },
            ],
          }
        : {}),
    },
    orderBy: [{ detectedAt: 'desc' }, { id: 'desc' }],
    take: page.limit,
    select: ITEM_SELECT,
  });
}

export function countOpenNicknameReviews(
  client: Pick<NicknameReviewClient, 'nicknameReviewItem'>,
): Promise<number> {
  return client.nicknameReviewItem.count({ where: { status: 'OPEN' } });
}

export function findNicknameReview(
  tx: Pick<NicknameReviewClient, 'nicknameReviewItem'>,
  id: string,
): Promise<NicknameReviewRow | null> {
  return tx.nicknameReviewItem.findUnique({ where: { id }, select: ITEM_SELECT });
}

/** Closes an open item as nothing wrong and keeps what was judged; null when it is no longer open. */
export async function dismissNicknameReview(
  tx: NicknameReviewClient,
  input: {
    readonly id: string;
    readonly member: JudgedNickname;
    readonly operatorAuditEventId: string;
    readonly now: Date;
  },
): Promise<NicknameReviewRow | null> {
  const list = await readNicknameTermList(tx);
  const changed = await tx.nicknameReviewItem.updateMany({
    where: { id: input.id, status: 'OPEN' },
    data: {
      status: 'DISMISSED',
      closedAt: input.now,
      operatorAuditEventId: input.operatorAuditEventId,
      dismissedIdentityUpdatedAt: input.member.identityUpdatedAt,
      dismissedTermIds: termsFindingNickname(input.member, list).map(({ id }) => id),
      updatedAt: input.now,
    },
  });
  return changed.count === 1 ? findNicknameReview(tx, input.id) : null;
}

/** Closes the member's open item, if there is one, because an operator replaced the nickname it is about. */
export async function closeNicknameReviewAsEnforced(
  tx: Pick<NicknameReviewClient, 'nicknameReviewItem'>,
  input: { readonly userId: string; readonly operatorAuditEventId: string; readonly now: Date },
): Promise<void> {
  const { userId, operatorAuditEventId, now } = input;
  await tx.nicknameReviewItem.updateMany({
    where: { userId, status: 'OPEN' },
    data: { status: 'ENFORCED', closedAt: now, operatorAuditEventId, updatedAt: now },
  });
}

function* batches(ids: readonly string[]): Generator<string[]> {
  for (let start = 0; start < ids.length; start += BATCH_SIZE) {
    yield ids.slice(start, start + BATCH_SIZE);
  }
}
