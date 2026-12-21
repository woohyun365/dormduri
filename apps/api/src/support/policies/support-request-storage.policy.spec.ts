import { describe, expect, it } from 'vitest';
import { SupportFaqSurface, SupportTicketCategory } from '@repo/database/enums';
import {
  createSupportTicketRequestSchema,
  listSupportFaqQuerySchema,
  listSupportTicketsQuerySchema,
} from '@repo/shared/support';
import {
  storedCreateSupportTicketRequestSchema,
  storedListSupportFaqQuerySchema,
  storedListSupportTicketsQuerySchema,
  storedSupportTicketCategorySchema,
} from './support-request-storage.policy.js';

const ticket = { category: 'BUG', subject: '문의', body: '문의 본문' };

describe('support request storage policy', () => {
  // Fails when the database gains a value: the routes then take the shared schemas and the policy is deleted.
  it('accepts exactly the categories and the FAQ surface the database stores', () => {
    expect([...storedSupportTicketCategorySchema.options].sort()).toEqual(
      Object.values(SupportTicketCategory).sort(),
    );
    expect(Object.values(SupportFaqSurface)).toEqual(['SUPPORT_CENTER']);
  });

  it.each([
    [
      'create category',
      createSupportTicketRequestSchema,
      storedCreateSupportTicketRequestSchema,
      { ...ticket, category: 'PRIVACY_REQUEST' },
    ],
    [
      'create FAQ source',
      createSupportTicketRequestSchema,
      storedCreateSupportTicketRequestSchema,
      { ...ticket, sourceFaqArticleId: 'faq-1' },
    ],
    [
      'list category',
      listSupportTicketsQuerySchema,
      storedListSupportTicketsQuerySchema,
      { category: 'PRIVACY_REQUEST' },
    ],
    [
      'FAQ category',
      listSupportFaqQuerySchema,
      storedListSupportFaqQuerySchema,
      { category: 'PRIVACY_REQUEST' },
    ],
    [
      'FAQ surface',
      listSupportFaqQuerySchema,
      storedListSupportFaqQuerySchema,
      { surface: 'LANDING' },
    ],
  ])(
    'refuses a value the contract names and the database cannot store: %s',
    (_, shared, stored, input) => {
      expect(shared.safeParse(input).success).toBe(true);
      expect(stored.safeParse(input).success).toBe(false);
    },
  );

  it('keeps the shared rules and defaults for every other request', () => {
    expect(storedCreateSupportTicketRequestSchema.parse(ticket)).toEqual({
      ...ticket,
      emailReplyConsent: false,
    });
    expect(
      storedCreateSupportTicketRequestSchema.safeParse({ ...ticket, category: 'APPEAL' }).success,
    ).toBe(false);
    expect(
      storedCreateSupportTicketRequestSchema.safeParse({
        ...ticket,
        category: 'APPEAL',
        appealCategory: 'REPORT_RESULT',
      }).success,
    ).toBe(false);
    expect(
      storedCreateSupportTicketRequestSchema.safeParse({ ...ticket, unknown: true }).success,
    ).toBe(false);
    expect(storedListSupportTicketsQuerySchema.parse({ category: 'BUG' })).toEqual({
      category: 'BUG',
      limit: 20,
    });
    expect(storedListSupportFaqQuerySchema.parse({ category: null })).toEqual({ category: null });
  });
});
