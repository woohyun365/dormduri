import { Injectable } from '@nestjs/common';
import {
  PRODUCT_METRICS_POLICY_ROWS,
  PRODUCT_METRICS_POLICY_TABLE,
} from '@repo/product-metrics-contract';
import { findPrivacyPolicyRowsSince } from '#compliance/legal/queries/privacy-policy-retention-rows.query.js';
import { PrismaService } from '#platform/database/prisma.service.js';
import { collectionAnswerHoldsMs } from './collection-cache.policy.js';

/** The first Korean day the service may count, or null while the privacy policy in effect does not say it counts. */
export type CountingSince = string | null;

/**
 * Whether the service counts now. The privacy policy in effect decides it, so nobody turns it on by hand and a later
 * version without the rows stops it (docs/policies/operational-observability.md OO-R6). An answer is kept for a minute; a
 * failed read is not kept, and whoever asked counts nothing.
 */
@Injectable()
export class ProductMetricsCollection {
  private answer: { readonly since: CountingSince; readonly holdsUntilMs: number } | null = null;
  private reading: Promise<CountingSince> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  countingSince(): Promise<CountingSince> {
    if (this.answer && Date.now() < this.answer.holdsUntilMs) {
      return Promise.resolve(this.answer.since);
    }
    this.reading ??= this.read().finally(() => {
      this.reading = null;
    });
    return this.reading;
  }

  private async read(): Promise<CountingSince> {
    const askedAtMs = Date.now();
    const now = await this.prisma.getDatabaseNow();
    const since = await findPrivacyPolicyRowsSince(
      this.prisma,
      { caption: PRODUCT_METRICS_POLICY_TABLE, rows: Object.values(PRODUCT_METRICS_POLICY_ROWS) },
      now,
    );
    this.answer = { since, holdsUntilMs: askedAtMs + collectionAnswerHoldsMs(now) };
    return since;
  }
}
