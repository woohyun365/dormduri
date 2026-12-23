import type { Route } from 'next';
import { z } from 'zod';
import {
  moderationTermCategorySchema,
  moderationTermSourceSchema,
  moderationTermSurfaceSchema,
  type PageCursor,
} from '@repo/shared/backoffice';

const addressSchema = z.object({
  text: z.string().trim().min(1).max(100).optional().catch(undefined),
  category: moderationTermCategorySchema.optional().catch(undefined),
  surface: moderationTermSurfaceSchema.optional().catch(undefined),
  source: moderationTermSourceSchema.optional().catch(undefined),
  active: z.enum(['true', 'false']).optional().catch(undefined),
});

/** What the word list keeps in its address; a filter it does not know is left out. */
export type TermAddress = z.infer<typeof addressSchema>;
export const readTermAddress = (params: Record<string, string>): TermAddress =>
  addressSchema.parse(params);

export function termListHref(address: TermAddress, page?: PageCursor): Route {
  const entries = Object.entries({ ...address, ...page }).filter(
    (entry): entry is [string, string] => Boolean(entry[1]),
  );
  const query = new URLSearchParams(entries).toString();
  return (query ? `/moderation/terms?${query}` : '/moderation/terms') as Route;
}
