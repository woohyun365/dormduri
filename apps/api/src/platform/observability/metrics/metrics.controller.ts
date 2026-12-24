import { Controller, Get, Header, HttpStatus, Optional, Res, UseGuards } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { Public } from '../../../auth/access/auth-access.decorator.js';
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
      // An expected answer during a deployment. Thrown, it would reach the error log and Sentry on every deployment.
      this.adapterHost.httpAdapter.status(response, HttpStatus.SERVICE_UNAVAILABLE);
      return '';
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
