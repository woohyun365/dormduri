import type { Route } from 'next';
import { z } from 'zod';
import type { BackofficeFaqArticleListQuery } from '@repo/shared/backoffice';
import { supportFaqSurfaceSchema, supportTicketCategorySchema } from '@repo/shared/support';

/** The periods of the inquiry counts, as the API takes them; the address leaves the default out. */
export const STATS_DAYS = ['7', '30', '90'] as const;
export const DEFAULT_STATS_DAYS = '30';

const listAddressSchema = z.object({
  published: z.enum(['true', 'false']).optional(),
  category: supportTicketCategorySchema.optional(),
  surface: supportFaqSurfaceSchema.optional(),
  days: z.enum(STATS_DAYS).optional(),
});

/** What the FAQ page keeps in its address: the filters of the list and the period of the counts beside it. */
export type FaqListAddress = z.infer<typeof listAddressSchema>;

/** An address the page does not know opens the whole list. */
export function readFaqListAddress(params: Record<string, string>): FaqListAddress {
  const parsed = listAddressSchema.safeParse(params);
  return parsed.success ? parsed.data : {};
}

/** The API query of an address, without the period: the counts are a read of their own. */
export function faqListQuery({
  published,
  category,
  surface,
}: FaqListAddress): Partial<BackofficeFaqArticleListQuery> {
  return {
    ...(published ? { published: published === 'true' } : {}),
    ...(category ? { category } : {}),
    ...(surface ? { surface } : {}),
  };
}

export function faqListHref({ published, category, surface, days }: FaqListAddress): Route {
  const query = new URLSearchParams({
    ...(published ? { published } : {}),
    ...(category ? { category } : {}),
    ...(surface ? { surface } : {}),
    ...(days && days !== DEFAULT_STATS_DAYS ? { days } : {}),
  }).toString();
  return (query ? `/faq?${query}` : '/faq') as Route;
}
