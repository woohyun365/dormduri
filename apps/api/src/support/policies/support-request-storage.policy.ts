import {
  createSupportTicketRequestSchema,
  listSupportFaqQuerySchema,
  listSupportTicketsQuerySchema,
  supportTicketCategorySchema,
  type CreateSupportTicketRequest,
  type ListSupportFaqQuery,
  type ListSupportTicketsQuery,
} from '@repo/shared/support';
import type { SupportTicketCategory } from '@repo/database/enums';

/**
 * Request values this API accepts. The shared contract is ahead of the database: Web has to read the `PRIVACY_REQUEST`
 * category before the API writes it, while the database has no such category, no second FAQ surface and no column for the
 * FAQ article a ticket came from. The API answers those request values with 400 instead of failing on the write or
 * dropping them unseen. When the database gains them, the routes take the shared schemas and this file goes away.
 */
export const storedSupportTicketCategorySchema = supportTicketCategorySchema.exclude([
  'PRIVACY_REQUEST',
]);

export const storedCreateSupportTicketRequestSchema = createSupportTicketRequestSchema
  .safeExtend({ category: storedSupportTicketCategorySchema })
  .refine((request) => (request.sourceFaqArticleId ?? null) === null, {
    path: ['sourceFaqArticleId'],
    message: '아직 받지 않는 값입니다.',
  });
export const storedListSupportTicketsQuerySchema = listSupportTicketsQuerySchema.extend({
  category: storedSupportTicketCategorySchema.optional().nullable(),
});
export const storedListSupportFaqQuerySchema = listSupportFaqQuerySchema
  .omit({ surface: true })
  .extend({ category: storedSupportTicketCategorySchema.optional().nullable() });

export type StoredCreateSupportTicketRequest = Omit<CreateSupportTicketRequest, 'category'> & {
  category: SupportTicketCategory;
};
export type StoredListSupportTicketsQuery = Omit<ListSupportTicketsQuery, 'category'> & {
  category?: SupportTicketCategory | null;
};
export type StoredListSupportFaqQuery = Omit<ListSupportFaqQuery, 'category' | 'surface'> & {
  category?: SupportTicketCategory | null;
};
