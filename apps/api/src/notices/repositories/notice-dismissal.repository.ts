import { Injectable } from '@nestjs/common';
import { isPrismaKnownRequestError } from '../../platform/database/prisma-error.js';
import { PrismaService } from '../../platform/database/prisma.service.js';
import { buildPublishedNoticeWhere } from './global-notice.repository.js';

@Injectable()
export class NoticeDismissalRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The notices the member closed among those shown now or withdrawn in the last `withdrawnWithinMs`, the newest first. */
  async listNoticeIds(input: { userId: string; withdrawnWithinMs: number }): Promise<string[]> {
    const now = await this.prisma.getDatabaseNow();
    const rows = await this.prisma.noticeDismissal.findMany({
      where: {
        userId: input.userId,
        notice: {
          OR: [
            buildPublishedNoticeWhere({ now }),
            {
              status: 'WITHDRAWN',
              withdrawnAt: { gt: new Date(now.getTime() - input.withdrawnWithinMs) },
            },
          ],
        },
      },
      select: { noticeId: true },
      orderBy: [{ notice: { publishedAt: 'desc' } }, { noticeId: 'desc' }],
    });
    return rows.map((row) => row.noticeId);
  }

  /**
   * Keeps the first record when the member closed the notice before. The user API role may add rows and not change them,
   * so this inserts with ON CONFLICT DO NOTHING. False when the notice no longer exists.
   */
  async add(input: { userId: string; noticeId: string }): Promise<boolean> {
    try {
      await this.prisma.noticeDismissal.createMany({ data: [input], skipDuplicates: true });
      return true;
    } catch (error) {
      if (isPrismaKnownRequestError(error, 'P2003')) return false;
      throw error;
    }
  }
}
