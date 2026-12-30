import { supportTicketCategorySchema, type SupportTicketCategory } from '@repo/shared/support';
import { supportCategoryLabels } from './supportCopy';
import type { FaqEntry } from './supportRows';

/** The topics the help center always lists; the other kinds are listed once they have a question. */
const usual: ReadonlySet<SupportTicketCategory> = new Set([
  'ACCOUNT',
  'SEASON',
  'MATCHING',
  'REPORT_OR_BLOCK',
  'OTHER',
]);

/** The topics beside the questions, with the one the address names also when it has none. */
export function faqTopics(
  items: readonly FaqEntry[],
  shown: SupportTicketCategory | null,
): readonly SupportTicketCategory[] {
  return supportTicketCategorySchema.options.filter(
    (kind) => usual.has(kind) || kind === shown || items.some((item) => item.category === kind),
  );
}

// Written with or without spaces, a word is the same ('연락처 공개', '연락처공개').
const plain = (text: string) => text.normalize('NFC').toLowerCase().replace(/\s+/gu, '');

/** The questions that hold every word looked for, in the question, its answer or its topic; all of them for no word. */
export function findFaqs(items: readonly FaqEntry[], query: string): readonly FaqEntry[] {
  const words = query.split(/\s+/u).map(plain).filter(Boolean);
  if (words.length === 0) return items;
  return items.filter(({ category, question, answer }) => {
    const parts = [supportCategoryLabels[category], question, answer].map(plain);
    return words.every((word) => parts.some((part) => part.includes(word)));
  });
}
