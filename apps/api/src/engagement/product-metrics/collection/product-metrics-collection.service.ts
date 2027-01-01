import { Injectable } from '@nestjs/common';
import {
  PRODUCT_METRICS_POLICY_ROWS,
  PRODUCT_METRICS_POLICY_TABLE,
} from '@repo/product-metrics-contract';
import { PrivacyPolicyRowsReader } from '#compliance/legal/queries/privacy-policy-rows.reader.js';
import { PrismaService } from '#platform/database/prisma.service.js';

/** The first Korean day the service may count, or null while the privacy policy in effect does not say it counts. */
export type CountingSince = string | null;

/**
 * Whether the service counts now. The privacy policy in effect decides it
 * (docs/policies/operational-observability.md OO-R6).
 */
@Injectable()
export class ProductMetricsCollection extends PrivacyPolicyRowsReader {
  constructor(prisma: PrismaService) {
    super(prisma, {
      caption: PRODUCT_METRICS_POLICY_TABLE,
      rows: Object.values(PRODUCT_METRICS_POLICY_ROWS),
    });
  }

  countingSince(): Promise<CountingSince> {
    return this.disclosedSince();
  }
}
