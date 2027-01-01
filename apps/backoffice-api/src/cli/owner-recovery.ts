import 'reflect-metadata';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { RoleAssignmentStore } from '#operator/access-control/roles/role-assignment.store.js';
import {
  issueOutOfBandPasswordReset,
  OwnerRecoveryRefusedError,
  revokeOwner,
} from '#operator/admin-identity/owner-recovery/owner-recovery.js';
import { AdminSessionService } from '#operator/admin-identity/session/admin-session.service.js';
import { AdminAuditWriter } from '#operator/audit/admin-audit-writer.js';
import { BackofficeRuntimePrisma } from '#platform/database/backoffice-prisma.js';
import { BackofficeMetrics } from '#platform/observability/backoffice-metrics.js';
import { SystemClock } from '#platform/time/clock.js';
import { errorName } from '#platform/observability/error-name.js';

/**
 * One-off owner recovery (operator-access.md OA-R14), run by the Owner through SSM Run Command:
 *   node dist/cli/owner-recovery.js --action <revoke-owner|issue-password-reset> --email <email>
 * It needs only BACKOFFICE_DATABASE_URL. A reset code is printed once; it works once within 15
 * minutes and is stored only as a hash. A refused command changes nothing and exits 2.
 */
const inputSchema = z.object({
  action: z.enum(['revoke-owner', 'issue-password-reset']),
  email: z.string().trim().toLowerCase().pipe(z.email()),
});

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: { action: { type: 'string' }, email: { type: 'string' } },
    strict: true,
  });
  const input = inputSchema.safeParse(values);
  const url = process.env.BACKOFFICE_DATABASE_URL;
  if (!input.success || !url) {
    process.stderr.write(
      'usage: owner-recovery --action <revoke-owner|issue-password-reset> --email <email> (BACKOFFICE_DATABASE_URL required)\n',
    );
    return 64;
  }
  const { action, email } = input.data;
  const prisma = new BackofficeRuntimePrisma({
    url,
    poolMax: 1,
    applicationName: 'dormduri-backoffice-owner-recovery',
  });
  const clock = new SystemClock();
  const audit = new AdminAuditWriter(new BackofficeMetrics('owner-recovery'));
  const deps = { prisma, audit, roles: new RoleAssignmentStore(), clock };
  try {
    if (action === 'revoke-owner') {
      const sessions = new AdminSessionService(prisma, audit, clock);
      await revokeOwner({ ...deps, sessions }, { email });
      process.stdout.write(`${JSON.stringify({ event: 'backoffice_owner_revoked' })}\n`);
      return 0;
    }
    const reset = await issueOutOfBandPasswordReset(deps, { email });
    process.stdout.write(
      `${JSON.stringify({ event: 'backoffice_password_reset_issued', code: reset.code, expiresAt: reset.expiresAt })}\n`,
    );
    return 0;
  } catch (error) {
    if (error instanceof OwnerRecoveryRefusedError) {
      process.stderr.write(
        `${JSON.stringify({ event: 'backoffice_owner_recovery_refused', action, reason: error.reason })}\n`,
      );
      return 2;
    }
    process.stderr.write(
      `${JSON.stringify({ event: 'backoffice_owner_recovery_failed', action, errorName: errorName(error) })}\n`,
    );
    return 1;
  } finally {
    await prisma.close();
  }
}

process.exitCode = await main();
