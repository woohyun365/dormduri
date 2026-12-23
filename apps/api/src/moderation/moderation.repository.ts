import { Injectable } from '@nestjs/common';
import { findActiveModerationTerms } from '@repo/moderation-data-access';
import type { ModerationTermsByCategory, PublicTextSurface } from '@repo/moderation-util';
import { PrismaService } from '../platform/database/prisma.service.js';

@Injectable()
export class ModerationRepository {
  constructor(private readonly prisma: PrismaService) {}

  findActiveTerms(surface: PublicTextSurface): Promise<ModerationTermsByCategory> {
    return findActiveModerationTerms(this.prisma, surface);
  }
}
