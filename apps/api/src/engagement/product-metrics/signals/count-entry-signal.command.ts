import { Injectable, Logger } from '@nestjs/common';
import {
  entryChannelSchema,
  PRODUCT_METRICS,
  type EntryChannel,
  type EntrySignalRequest,
  type EntrySignalNotCountedReason,
  type EntrySignalResponse,
} from '@repo/product-metrics-contract';
import { addEntrySignal } from '@repo/database/sql';
import { PrismaService } from '#platform/database/prisma.service.js';
import { ProductMetricsCollection } from '../collection/product-metrics-collection.service.js';
import { ProductMetricsMetricsService } from '../observability/product-metrics-metrics.service.js';
import { errorType } from '#platform/observability/logging/error-type.js';

const notCounted = (reason: EntrySignalNotCountedReason): EntrySignalResponse => ({
  counted: false,
  reason,
});

/** The channel when the signal names no registered link: the decided one, or OTHER for tags nobody registered. */
export function fallbackChannelOf(signal: EntrySignalRequest): EntryChannel {
  return 'tags' in signal ? 'OTHER' : signal.channel;
}

/** Adds one signal of a browser that is not logged in to today's totals. Nothing it was sent is written to a log. */
@Injectable()
export class CountEntrySignalCommand {
  private readonly logger = new Logger(CountEntrySignalCommand.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly collection: ProductMetricsCollection,
    private readonly metrics: ProductMetricsMetricsService,
  ) {}

  /** A signal that cannot be counted is answered as not counted: the visitor never sees an error. */
  async execute(signal: EntrySignalRequest): Promise<EntrySignalResponse> {
    try {
      if ((await this.collection.countingSince()) === null) {
        this.metrics.recordEntrySignal('not_counting');
        return notCounted('NOT_COUNTING');
      }
      const answer = await this.add(signal);
      this.metrics.recordEntrySignal('counted');
      return answer;
    } catch (error) {
      this.metrics.recordEntrySignal('failed');
      this.logger.error(`entry signal was not counted: ${errorType(error)}`);
      return notCounted('FAILED');
    }
  }

  private async add(signal: EntrySignalRequest): Promise<EntrySignalResponse> {
    const { action, entryPage } = signal;
    const tags = 'tags' in signal ? signal.tags : null;
    const [row] = await this.prisma.$queryRawTyped<addEntrySignal.Result>(
      addEntrySignal(
        action,
        [...PRODUCT_METRICS[action].axes],
        entryPage,
        'linkId' in signal ? signal.linkId : null,
        tags?.source ?? null,
        tags?.medium ?? null,
        tags?.campaign ?? null,
        fallbackChannelOf(signal),
      ),
    );
    if (!row?.day) {
      throw new Error('[ProductMetrics] a counted signal returns its day');
    }
    const source = {
      channel: entryChannelSchema.parse(row.channel),
      entryPage,
      linkId: row.linkId,
    };
    return { counted: true, day: row.day, source };
  }
}
