import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import type { SupportFaqSurface, SupportTicketCategory } from '@repo/database/enums';
import { PrismaService } from '../../platform/database/prisma.service.js';

const supportFaqSelect = {
  id: true,
  category: true,
  question: true,
  answer: true,
} as const;

const supportFaqPlacementSelect = {
  article: {
    select: supportFaqSelect,
  },
} as const;

type SupportFaqPlacementRecord = Prisma.SupportFaqPlacementGetPayload<{
  select: typeof supportFaqPlacementSelect;
}>;

export type SupportFaqRecord = Readonly<{
  id: string;
  category: SupportTicketCategory;
  question: string;
  answer: string;
}>;

function toPlacementSupportFaqRecord(placement: SupportFaqPlacementRecord): SupportFaqRecord {
  return placement.article;
}

@Injectable()
export class SupportFaqRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listPublished(input: {
    surface: SupportFaqSurface;
    category?: SupportTicketCategory | null;
  }): Promise<SupportFaqRecord[]> {
    const placements = await this.prisma.supportFaqPlacement.findMany({
      where: {
        surface: input.surface,
        article: {
          published: true,
          ...(input.category ? { category: input.category } : {}),
        },
      },
      orderBy: [{ sortOrder: 'asc' }, { articleId: 'asc' }],
      select: supportFaqPlacementSelect,
    });

    return placements.map(toPlacementSupportFaqRecord);
  }

  async findPublishedById(input: {
    id: string;
    surface: SupportFaqSurface;
  }): Promise<SupportFaqRecord | null> {
    const placement = await this.prisma.supportFaqPlacement.findFirst({
      where: {
        articleId: input.id,
        surface: input.surface,
        article: { published: true },
      },
      select: supportFaqPlacementSelect,
    });

    return placement ? toPlacementSupportFaqRecord(placement) : null;
  }
}
