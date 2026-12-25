import { HttpAdapterHost, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import { ApiExceptionFilter } from '../../http/api-exception.filter.js';
import { createHttpAdapter } from '../../http/http-adapter.js';
import { AUTH_ACCESS_METADATA_KEY } from '../../security/access/auth-access.decorator.js';
import { RequestLoggingInterceptor } from '../logging/request-logging.interceptor.js';
import { setServerErrorReporter } from '../sentry/server-error-reporter.js';
import { HttpMetricsInterceptor } from './http-metrics.interceptor.js';
import { MetricsAuthGuard } from './metrics-auth.guard.js';
import { MetricsScrapeGate } from './metrics-scrape-gate.service.js';
import { MetricsController } from './metrics.controller.js';
import { PrometheusRegistryService } from './prometheus-registry.service.js';

describe('MetricsController', () => {
  it('bypasses the global authenticated-user guard so the metrics bearer guard owns access', () => {
    expect(Reflect.getMetadata(AUTH_ACCESS_METADATA_KEY, MetricsController)).toBe('public');
  });

  it('returns Prometheus text with registry content type', async () => {
    const setHeader = vi.fn();
    const host = new HttpAdapterHost();
    host.httpAdapter = { setHeader } as never;
    const controller = new MetricsController(
      {
        getContentType: () => 'text/plain; version=0.0.4; charset=utf-8',
        metrics: vi.fn(() => Promise.resolve('# HELP api_http_requests_total test\n')),
      } as unknown as PrometheusRegistryService,
      host,
    );
    const response = {};

    await expect(controller.scrape(response)).resolves.toContain('api_http_requests_total');
    expect(setHeader).toHaveBeenCalledWith(
      response,
      'Content-Type',
      'text/plain; version=0.0.4; charset=utf-8',
    );
  });

  it('does not set the success content type until collection resolves', async () => {
    let resolveCollection!: (text: string) => void;
    const collection = new Promise<string>((resolve) => {
      resolveCollection = resolve;
    });
    const setHeader = vi.fn();
    const getContentType = vi.fn(() => 'text/plain; version=0.0.4; charset=utf-8');
    const host = new HttpAdapterHost();
    host.httpAdapter = { setHeader } as never;
    const controller = new MetricsController(
      { getContentType, metrics: () => collection } as unknown as PrometheusRegistryService,
      host,
    );
    const response = {};
    const scrape = controller.scrape(response);

    expect(setHeader).not.toHaveBeenCalled();
    expect(getContentType).not.toHaveBeenCalled();
    resolveCollection('# HELP api_http_requests_total test\n');
    await expect(scrape).resolves.toBe('# HELP api_http_requests_total test\n');
    expect(setHeader).toHaveBeenCalledExactlyOnceWith(
      response,
      'Content-Type',
      'text/plain; version=0.0.4; charset=utf-8',
    );
  });

  it('leaves success headers unset when collection rejects', async () => {
    const failure = new Error('registry unavailable');
    const setHeader = vi.fn();
    const getContentType = vi.fn();
    const host = new HttpAdapterHost();
    host.httpAdapter = { setHeader } as never;
    const controller = new MetricsController(
      {
        getContentType,
        metrics: vi.fn().mockRejectedValue(failure),
      } as unknown as PrometheusRegistryService,
      host,
    );

    await expect(controller.scrape({})).rejects.toBe(failure);
    expect(setHeader).not.toHaveBeenCalled();
    expect(getContentType).not.toHaveBeenCalled();
  });

  it('answers 404 without collecting or recording a server error while another instance owns the answer', async () => {
    const metrics = vi.fn(() => Promise.resolve('api_up 1\n'));
    const gate = new MetricsScrapeGate();
    let refuses = true;
    gate.refuseWhile(() => refuses);
    const module = await Test.createTestingModule({
      controllers: [MetricsController],
      providers: [
        {
          provide: PrometheusRegistryService,
          useValue: { getContentType: () => 'text/plain', metrics },
        },
        { provide: MetricsScrapeGate, useValue: gate },
      ],
    })
      .overrideGuard(MetricsAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();
    const app = module.createNestApplication(createHttpAdapter(false), { logger: false });
    const write = vi.fn();
    const httpMetrics = {
      recordException: vi.fn(),
      recordRequest: vi.fn(),
      startRequest: () => () => undefined,
    };
    const reportToSentry = vi.fn();
    setServerErrorReporter(reportToSentry);
    app.useGlobalFilters(
      new ApiExceptionFilter({ write } as never, httpMetrics as never, app.get(HttpAdapterHost)),
    );
    app.useGlobalInterceptors(
      new RequestLoggingInterceptor({ write } as never, new Reflector()),
      new HttpMetricsInterceptor(httpMetrics as never, new Reflector()),
    );

    try {
      await app.listen(0, '127.0.0.1');
      const { port } = app.getHttpServer().address() as AddressInfo;
      const scrape = () => fetch(`http://127.0.0.1:${port}/internal/metrics`);

      const refused = await scrape();
      expect(refused.status).toBe(404);
      expect(metrics).not.toHaveBeenCalled();
      // A deployment refuses scrapes by design, so none of them may look like a server error.
      await vi.waitFor(() => expect(httpMetrics.recordRequest).toHaveBeenCalledOnce());
      expect(httpMetrics.recordRequest).toHaveBeenCalledWith(
        expect.objectContaining({ statusCode: 404 }),
      );
      expect(write.mock.calls.map(([level]) => level as string)).toEqual(['info', 'warn']);
      expect(reportToSentry).not.toHaveBeenCalled();

      refuses = false;
      const answered = await scrape();
      expect(answered.status).toBe(200);
      await expect(answered.text()).resolves.toBe('api_up 1\n');
    } finally {
      setServerErrorReporter(undefined);
      await app.close();
    }
  });
});
