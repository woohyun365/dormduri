import { getDatabaseTableMaintenanceStats } from '@repo/database/sql';
import { errorName } from './error-name.js';
import type { BackofficeRuntimePrisma } from '../database/backoffice-prisma.js';
import type { BackofficeLogger } from './backoffice-logger.js';
import type { BackofficeMetrics } from './backoffice-metrics.js';

export const BACKOFFICE_TABLE_STATS_INTERVAL_MS = 15 * 60 * 1_000;

/**
 * Admin tables the records cleanup job deletes from or rewrites (README §5), the backoffice share of
 * the maintenance baseline in `infra/database/README.md` (DA-14). The gauges have the shape of the
 * user API's `api_db_table_*`; the label is the table name as PostgreSQL stores it.
 */
export const BACKOFFICE_MAINTENANCE_TABLES = [
  'AdminAuditEvent',
  'AdminRoleAssignment',
  'AdminApprovalRequest',
  'AdminAccount',
  'AdminSession',
  'AdminWebAuthnChallenge',
  'AdminInvitation',
  'AdminPasswordReset',
] as const;

/** Reads `pg_stat_user_tables` for the admin tables and sets the table gauges. */
export class BackofficeTableStats {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly metrics: BackofficeMetrics,
    private readonly logger: BackofficeLogger,
  ) {}

  async collectOnce(): Promise<void> {
    try {
      const rows = await this.prisma.$queryRawTyped(
        getDatabaseTableMaintenanceStats([...BACKOFFICE_MAINTENANCE_TABLES]),
      );
      this.metrics.tableMaintenance(
        rows.flatMap((row) =>
          row.tableName === null
            ? []
            : [
                {
                  table: row.tableName,
                  liveTuples: row.liveTuples ?? 0,
                  deadTuples: row.deadTuples ?? 0,
                  lastAutovacuumEpochSeconds: row.lastAutovacuumEpochSeconds,
                },
              ],
        ),
      );
    } catch (error) {
      // The driver message can carry connection details, so only the error type is logged.
      this.logger.event('error', 'backoffice_table_stats_failed', {
        error: errorName(error),
      });
      throw error;
    }
  }
}
