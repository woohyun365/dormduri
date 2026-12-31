import type { ServerResponse } from 'node:http';
import { Injectable, type NestMiddleware } from '@nestjs/common';
import {
  ProductMetricsMetricsService,
  type EntrySignalOutcome,
} from '../observability/product-metrics-metrics.service.js';

const OUTCOMES: Readonly<Partial<Record<number, EntrySignalOutcome>>> = {
  400: 'refused',
  429: 'limited',
};

/**
 * Counts the signals that never reach the command: the closed lists or the request limit answered first. A visit lost
 * there cannot be counted later, so it has to be seen. Nothing of the request is read.
 */
@Injectable()
export class RefusedEntrySignalMiddleware implements NestMiddleware {
  constructor(private readonly metrics: ProductMetricsMetricsService) {}

  use(
    _request: unknown,
    response: Pick<ServerResponse, 'once' | 'statusCode'>,
    next: () => void,
  ): void {
    response.once('finish', () => {
      const outcome = OUTCOMES[response.statusCode];
      if (outcome) this.metrics.recordEntrySignal(outcome);
    });
    next();
  }
}
