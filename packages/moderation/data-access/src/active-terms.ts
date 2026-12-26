import type { ModerationSurface, Prisma } from '@repo/database/client';
import type { ModerationTermsByCategory, PublicTextSurface } from '@repo/moderation-util';

export type ActiveTermsClient = Pick<Prisma.TransactionClient, 'moderationTerm'>;

/** The active terms that judge a surface: the terms of every surface and its own. */
export async function findActiveModerationTerms(
  client: ActiveTermsClient,
  surface: PublicTextSurface,
): Promise<ModerationTermsByCategory> {
  const rows = await client.moderationTerm.findMany({
    where: {
      isActive: true,
      surface: { in: ['ALL', toModerationSurface(surface)] },
    },
    select: {
      normalizedTerm: true,
      matchMode: true,
      category: true,
    },
  });
  const entriesOf = (category: (typeof rows)[number]['category']) =>
    rows
      .filter((row) => row.category === category)
      .map((row) => ({
        normalizedTerm: row.normalizedTerm,
        matchMode: row.matchMode,
        term: row.normalizedTerm,
      }));

  return { blocked: entriesOf('BLOCKED_TEXT'), reserved: entriesOf('RESERVED_NICKNAME') };
}

function toModerationSurface(surface: PublicTextSurface): ModerationSurface {
  switch (surface) {
    case 'nickname':
      return 'NICKNAME';
    case 'intro':
    case 'matchRequestNote':
      return 'INTRO';
  }
}
