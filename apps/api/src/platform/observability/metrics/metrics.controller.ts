import {
  Controller,
  Get,
  Header,
  NotFoundException,
  Optional,
  Res,
  UseGuards,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { Public } from '../../security/access/auth-access.decorator.js';
import { DEFAULT_METRICS_ROUTE } from '../observability.config.js';
import { MetricsAuthGuard } from './metrics-auth.guard.js';
import { MetricsScrapeGate } from './metrics-scrape-gate.service.js';
import { PrometheusRegistryService } from './prometheus-registry.service.js';

@Public()
@Controller(DEFAULT_METRICS_ROUTE)
@UseGuards(MetricsAuthGuard)
export class MetricsController {
  constructor(
    private readonly registry: PrometheusRegistryService,
    private readonly adapterHost: HttpAdapterHost,
    @Optional()
    private readonly scrapeGate?: MetricsScrapeGate,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async scrape(@Res({ passthrough: true }) response: unknown): Promise<string> {
    if (this.scrapeGate?.refuses()) {
      // Every deployment refuses scrapes. A 5xx would count each one as a server error in the logs, Sentry and the 5xx alert.
      throw new NotFoundException();
    }
    const metrics = await this.registry.metrics();
    this.adapterHost.httpAdapter.setHeader(
      response,
      'Content-Type',
      this.registry.getContentType(),
    );
    return metrics;
  }
}
