import { Injectable, Logger } from '@nestjs/common';
import type { EntrySource } from '@repo/product-metrics-contract';
import { PrismaService } from '#platform/database/prisma.service.js';
import {
  SignupSourceEraseRegistry,
  SignupSourceRecordRegistry,
} from '#user/account-lifecycle/ports/signup-source.port.js';
import { ProductMetricsCollection } from '../collection/product-metrics-collection.service.js';
import { ProductMetricsMetricsService } from '../observability/product-metrics-metrics.service.js';
import { errorType } from '#platform/observability/logging/error-type.js';

/** Keeps where a member came from after the signup is committed, and deletes it when they withdraw (DR-R30). */
@Injectable()
export class SignupSourceRegistration {
  private readonly logger = new Logger(SignupSourceRegistration.name);

  constructor(
    recorder: SignupSourceRecordRegistry,
    eraser: SignupSourceEraseRegistry,
    private readonly prisma: PrismaService,
    private readonly collection: ProductMetricsCollection,
    private readonly metrics: ProductMetricsMetricsService,
  ) {
    recorder.register({ record: (input) => void this.record(input) });
    eraser.register({
      eraseTx: async (tx, userId) => {
        await tx.signupAttribution.deleteMany({ where: { userId } });
      },
    });
  }

  // Nobody waits for it, so it must not reject. A signup without a row counts as an unknown source.
  private async record({ userId, source }: { userId: string; source: EntrySource }): Promise<void> {
    try {
      if ((await this.collection.countingSince()) === null) {
        this.metrics.recordSignupSource('not_counting');
        return;
      }
      const link = source.linkId
        ? await this.prisma.promotionLink.findUnique({
            where: { id: source.linkId },
            select: { id: true, channel: true },
          })
        : null;
      await this.prisma.signupAttribution.createMany({
        data: [
          {
            userId,
            channel: link?.channel ?? source.channel,
            entryPage: source.entryPage,
            promotionLinkId: link?.id ?? null,
          },
        ],
      });
      this.metrics.recordSignupSource('counted');
    } catch (error) {
      this.metrics.recordSignupSource('failed');
      this.logger.error(`signup source was not kept: ${errorType(error)}`);
    }
  }
}
