import { Controller, Get, Header, Res, UseGuards } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { Public } from '../../security/access/auth-access.decorator.js';
import { DEFAULT_METRICS_ROUTE } from '../observability.config.js';
import { MetricsAuthGuard } from './metrics-auth.guard.js';
import { PrometheusRegistryService } from './prometheus-registry.service.js';

@Public()
@Controller(DEFAULT_METRICS_ROUTE)
@UseGuards(MetricsAuthGuard)
export class MetricsController {
  constructor(
    private readonly registry: PrometheusRegistryService,
    private readonly adapterHost: HttpAdapterHost,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async scrape(@Res({ passthrough: true }) response: unknown): Promise<string> {
    const metrics = await this.registry.metrics();
    this.adapterHost.httpAdapter.setHeader(
      response,
      'Content-Type',
      this.registry.getContentType(),
    );
    return metrics;
  }
}
