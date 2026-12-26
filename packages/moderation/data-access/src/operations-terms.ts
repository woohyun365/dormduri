import type {
  ModerationMatchMode,
  ModerationSurface,
  ModerationTermCategory,
  ModerationTermSource,
  Prisma,
} from '@repo/database/client';
import { normalizeForModeration } from '@repo/moderation-util';

export type OperationsTermsClient = Pick<Prisma.TransactionClient, 'moderationTerm'>;

/** What an operator reads of a term. */
const TERM_SELECT = {
  id: true,
  term: true,
  category: true,
  matchMode: true,
  surface: true,
  source: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const satisfies Prisma.ModerationTermSelect;

export type ModerationTermRow = Prisma.ModerationTermGetPayload<{ select: typeof TERM_SELECT }>;

export interface ModerationTermFilter {
  /** Finds terms that contain this text, compared as the matching does. */
  readonly text?: string;
  readonly category?: ModerationTermCategory;
  readonly surface?: ModerationSurface;
  readonly source?: ModerationTermSource;
  readonly active?: boolean;
}

/** Newest first, by the creation time and the id: neither moves when a term is changed or seeded again. */
export function listModerationTerms(
  client: OperationsTermsClient,
  filter: ModerationTermFilter,
  page: {
    readonly after: { readonly time: Date; readonly id: string } | null;
    readonly limit: number;
  },
): Promise<ModerationTermRow[]> {
  const { after } = page;
  return client.moderationTerm.findMany({
    where: {
      ...(filter.text === undefined
        ? {}
        : { normalizedTerm: { contains: normalizeForModeration(filter.text) } }),
      ...(filter.category ? { category: filter.category } : {}),
      ...(filter.surface ? { surface: filter.surface } : {}),
      ...(filter.source ? { source: filter.source } : {}),
      ...(filter.active === undefined ? {} : { isActive: filter.active }),
      ...(after
        ? {
            createdAt: { lte: after.time },
            OR: [
              { createdAt: { lt: after.time } },
              { createdAt: after.time, id: { lt: after.id } },
            ],
          }
        : {}),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: page.limit,
    select: TERM_SELECT,
  });
}

/** Adds an operations term in use. The same word, category, mode and surface twice breaks the unique index (P2002). */
export function createOperationsTerm(
  tx: OperationsTermsClient,
  input: {
    readonly term: string;
    readonly category: ModerationTermCategory;
    readonly matchMode: ModerationMatchMode;
    readonly surface: ModerationSurface;
  },
  now: Date,
): Promise<ModerationTermRow> {
  return tx.moderationTerm.create({
    data: {
      term: input.term,
      normalizedTerm: normalizeForModeration(input.term),
      category: input.category,
      matchMode: input.matchMode,
      surface: input.surface,
      source: 'OPERATIONS',
      createdAt: now,
      updatedAt: now,
    },
    select: TERM_SELECT,
  });
}

export type OperationsTermUpdate =
  | { readonly outcome: 'not_found' }
  /** A term of the reference seed, another category, or a term saved since the operator read it. */
  | { readonly outcome: 'conflict' }
  | { readonly outcome: 'updated'; readonly term: ModerationTermRow };

/** Changes how an operations term applies; its word and category stay, so another word is another term. */
export async function updateOperationsTerm(
  tx: OperationsTermsClient,
  input: {
    readonly id: string;
    /** The category of the term the operator read. */
    readonly category: ModerationTermCategory;
    readonly expectedUpdatedAt: Date;
    readonly matchMode: ModerationMatchMode;
    readonly surface: ModerationSurface;
    readonly isActive: boolean;
  },
  now: Date,
): Promise<OperationsTermUpdate> {
  const read = await tx.moderationTerm.findUnique({ where: { id: input.id }, select: TERM_SELECT });
  if (!read) return { outcome: 'not_found' };
  if (
    read.source !== 'OPERATIONS' ||
    read.category !== input.category ||
    read.updatedAt.getTime() !== input.expectedUpdatedAt.getTime()
  ) {
    return { outcome: 'conflict' };
  }
  const changed = await tx.moderationTerm.updateMany({
    where: { id: read.id, source: 'OPERATIONS', updatedAt: read.updatedAt },
    data: {
      matchMode: input.matchMode,
      surface: input.surface,
      isActive: input.isActive,
      // The time is the version an operator reads, so it moves also when the clock has not.
      updatedAt: new Date(Math.max(now.getTime(), read.updatedAt.getTime() + 1)),
    },
  });
  if (changed.count !== 1) return { outcome: 'conflict' };
  const term = await tx.moderationTerm.findUniqueOrThrow({
    where: { id: read.id },
    select: TERM_SELECT,
  });
  return { outcome: 'updated', term };
}
