import { randomUUID } from 'node:crypto';
import {
  accountSessionEndChannel,
  accountSessionEndSignal,
  applyMemberRestriction,
  endMemberSessions,
} from '@repo/account-data-access';
import type { PrismaClient, UserAccountStatus } from '@repo/database/client';
import type { IntegrationTestSuiteHandle } from '#api-test/integration/_support/integration-suite.js';

/** Ends every session of a member as the backoffice API does it for an operator (AU-R155), on the suite's schema. */
export async function endMemberSessionsForOperator(
  suite: Pick<IntegrationTestSuiteHandle, 'prisma' | 'databaseSandbox'>,
  userId: string,
) {
  const now = await suite.prisma.getDatabaseNow();
  return suite.prisma.$transaction((tx) =>
    endMemberSessions(tx, {
      userId,
      operatorAuditEventId: randomUUID(),
      now,
      sessionEndSignal: accountSessionEndSignal(
        accountSessionEndChannel(suite.databaseSandbox.schemaName),
      ),
    }),
  );
}

/**
 * Restricts a member as the backoffice API does it when a report is decided: the account state, the change record and
 * the signal in one transaction. The user API role cannot write the account state, so the caller passes its own client.
 */
export async function restrictMemberForOperator(
  suite: Pick<IntegrationTestSuiteHandle, 'prisma' | 'databaseSandbox'>,
  client: PrismaClient,
  {
    userId,
    status,
    until,
  }: { readonly userId: string; readonly status: UserAccountStatus; readonly until: Date | null },
) {
  const now = await suite.prisma.getDatabaseNow();
  return client.$transaction((tx) =>
    applyMemberRestriction(tx, {
      userId,
      restriction: { status, until },
      operatorAuditEventId: randomUUID(),
      now,
      sessionEndSignal: accountSessionEndSignal(
        accountSessionEndChannel(suite.databaseSandbox.schemaName),
      ),
    }),
  );
}
