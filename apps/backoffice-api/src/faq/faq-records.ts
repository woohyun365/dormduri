import type { Prisma } from '@repo/database/client';
import type {
  BackofficeFaqArticleDetailResponse,
  BackofficeFaqArticleListResponse,
} from '@repo/shared/backoffice';
import { supportFaqSurfaceSchema } from '@repo/shared/support';

/** The list leaves the answer out (`backofficeFaqArticleListResponseSchema`). */
export const FAQ_SELECT = {
  id: true,
  category: true,
  question: true,
  published: true,
  createdAt: true,
  updatedAt: true,
  placements: { select: { surface: true, sortOrder: true } },
} satisfies Prisma.SupportFaqArticleSelect;

export const FAQ_DETAIL_SELECT = {
  ...FAQ_SELECT,
  answer: true,
} satisfies Prisma.SupportFaqArticleSelect;

export type FaqRow = Prisma.SupportFaqArticleGetPayload<{ select: typeof FAQ_SELECT }>;
export type FaqDetailRow = Prisma.SupportFaqArticleGetPayload<{
  select: typeof FAQ_DETAIL_SELECT;
}>;

type FaqSurface = FaqRow['placements'][number]['surface'];

const SURFACES = supportFaqSurfaceSchema.options;

/** One order for the placements of an article, whatever order the rows come in. */
function placementsInOrder(placements: FaqRow['placements']): FaqRow['placements'] {
  return SURFACES.flatMap((surface) => placements.filter((row) => row.surface === surface));
}

/**
 * The order members see: the order of the surface asked for, or without one the support center's, then the articles only
 * on the landing page, then the articles placed nowhere. Equal orders follow the id, as the member API does.
 */
export function inShownOrder<Row extends Pick<FaqRow, 'id' | 'placements'>>(
  rows: readonly Row[],
  surface?: FaqSurface,
): Row[] {
  const surfaces = surface ? [surface] : SURFACES;
  const place = (row: Row): readonly [number, number] => {
    for (const [index, name] of surfaces.entries()) {
      const placement = row.placements.find((candidate) => candidate.surface === name);
      if (placement) return [index, placement.sortOrder];
    }
    return [surfaces.length, 0];
  };
  return rows
    .map((row) => ({ row, place: place(row) }))
    .sort(
      (a, b) =>
        a.place[0] - b.place[0] ||
        a.place[1] - b.place[1] ||
        (a.row.id < b.row.id ? -1 : a.row.id > b.row.id ? 1 : 0),
    )
    .map(({ row }) => row);
}

export function serializeFaq(row: FaqRow): BackofficeFaqArticleListResponse['articles'][number] {
  return {
    id: row.id,
    category: row.category,
    question: row.question,
    placements: placementsInOrder(row.placements),
    published: row.published,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeFaqDetail(row: FaqDetailRow): BackofficeFaqArticleDetailResponse {
  return { article: { ...serializeFaq(row), answer: row.answer } };
}
