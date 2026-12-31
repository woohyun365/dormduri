import { Module } from '@nestjs/common';
import {
  NewBlockSourceRegistry,
  ReceivedReportSourceRegistry,
  SeasonCohortSourceRegistry,
} from './metric-sources.port.js';

const PORTS = [ReceivedReportSourceRegistry, NewBlockSourceRegistry, SeasonCohortSourceRegistry];

// The reads of the contexts above on their own, so the modules that implement them do not load ProductMetricsModule.
@Module({ providers: PORTS, exports: PORTS })
export class MetricSourcePortsModule {}
