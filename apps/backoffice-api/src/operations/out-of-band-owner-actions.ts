import type { BackofficeRuntimePrisma } from '#platform/database/backoffice-prisma.js';
import type { BackofficeLogger } from '#platform/observability/backoffice-logger.js';
import type { BackofficeMetrics } from '#platform/observability/backoffice-metrics.js';
import { errorName } from '#platform/observability/error-name.js';

export const OUT_OF_BAND_OWNER_ACTIONS_INTERVAL_MS = 60 * 1_000;

/**
 * The out-of-band owner commands (operator-access.md OA-R14) run in their own short process that no
 * scrape sees, so the API counts the system audit rows they leave every minute. The alert compares
 * the count with the last seven days, so a command run while the API was down still pages once the
 * API reads again. A failed read changes no gauge and the job goes stale after ten minutes.
 */
export class OutOfBandOwnerActions {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly metrics: BackofficeMetrics,
    private readonly logger: BackofficeLogger,
  ) {}

  async collectOnce(): Promise<void> {
    try {
      const measuredAt = await this.prisma.databaseNow();
      const rows = await this.prisma.adminAuditEvent.count({
        where: { actorType: 'SYSTEM', action: { in: ['OWNER_REVOKE', 'PASSWORD_RESET_ISSUE'] } },
      });
      this.metrics.outOfBandOwnerActionsRead(rows, measuredAt);
    } catch (error) {
      // The driver message can carry connection details, so only the error type is logged.
      this.logger.event('error', 'backoffice_out_of_band_owner_actions_failed', {
        error: errorName(error),
      });
      throw error;
    }
  }
}
