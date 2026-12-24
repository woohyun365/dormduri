import { describe, expect, it, vi } from 'vitest';
import { HttpAdapterHost } from '@nestjs/core';
import { AUTH_ACCESS_METADATA_KEY } from '../../../auth/access/auth-access.decorator.js';
import { MetricsScrapeGate } from './metrics-scrape-gate.service.js';
import { MetricsController } from './metrics.controller.js';
import type { PrometheusRegistryService } from './prometheus-registry.service.js';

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

  it('answers 503 without collecting while another instance owns the answer', async () => {
    const metrics = vi.fn(() => Promise.resolve(''));
    const host = new HttpAdapterHost();
    host.httpAdapter = { setHeader: vi.fn() } as never;
    const gate = new MetricsScrapeGate();
    let refuses = true;
    gate.refuseWhile(() => refuses);
    const controller = new MetricsController(
      { getContentType: () => 'text/plain', metrics } as unknown as PrometheusRegistryService,
      host,
      gate,
    );

    await expect(controller.scrape({})).rejects.toMatchObject({ status: 503 });
    expect(metrics).not.toHaveBeenCalled();

    refuses = false;
    await expect(controller.scrape({})).resolves.toBe('');
  });
});
