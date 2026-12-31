import { Controller, Get, Inject, Query } from '@nestjs/common';
import {
  productMetricsQuerySchema,
  type ProductMetricsQuery,
  type ProductMetricsResponse,
} from '@repo/product-metrics-contract';
import { ZodPipe } from '#platform/http/zod-pipe.js';
import { RequirePermission } from '#platform/security/route-access.js';
import { ProductMetricsReportService } from './product-metrics-report.service.js';

/** The product report (README §19). It names no member, so it records no view. */
@Controller('product-metrics')
export class ProductMetricsController {
  constructor(
    @Inject(ProductMetricsReportService) private readonly report: ProductMetricsReportService,
  ) {}

  @Get()
  @RequirePermission('admin:metrics:read')
  read(
    @Query(new ZodPipe(productMetricsQuerySchema)) query: ProductMetricsQuery,
  ): Promise<ProductMetricsResponse> {
    return this.report.read(query);
  }
}
