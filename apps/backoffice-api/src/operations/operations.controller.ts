import { Controller, Get, Inject } from '@nestjs/common';
import type { OperationsOverviewResponse } from '@repo/shared/backoffice';
import { RequirePermission } from '../platform/security/route-access.js';
import { BackofficeRuntimePrisma } from '../platform/database/backoffice-prisma.js';
import { readOperationsQueues, toOperationsOverview } from './operations-queue.js';

@Controller('operations')
export class OperationsController {
  constructor(@Inject(BackofficeRuntimePrisma) private readonly prisma: BackofficeRuntimePrisma) {}

  /**
   * Operations overview (FQ-12, BO-Q11): counts, oldest waits and the crossed thresholds, read on
   * each request with the collector's column reads. It carries no rows, bodies, contacts or ids.
   */
  @Get('overview')
  @RequirePermission('admin:operations:read')
  async overview(): Promise<OperationsOverviewResponse> {
    return toOperationsOverview(await readOperationsQueues(this.prisma));
  }
}
