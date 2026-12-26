import type { Route } from 'next';
import { z } from 'zod';
import { moderationTermListQuerySchema, type PageCursor } from '@repo/shared/backoffice';

/** What a field of a word takes: the API refuses a word without a letter or a number, which matching would drop. */
export const TERM_TEXT_INPUT = {
  maxLength: 100,
  pattern: String.raw`.*[\p{L}\p{N}].*`,
  title: '글자나 숫자를 하나 이상 넣으세요.',
} as const;

const { text, category, surface, source } = moderationTermListQuerySchema.shape;
const addressSchema = z.object({
  text: text.catch(undefined),
  category: category.catch(undefined),
  surface: surface.catch(undefined),
  source: source.catch(undefined),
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
