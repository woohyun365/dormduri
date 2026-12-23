import { randomUUID } from 'node:crypto';
import {
  accountSessionEndChannel,
  accountSessionEndSignal,
  endMemberSessions,
} from '@repo/account-data-access';
import type { IntegrationTestSuiteHandle } from '../_support/integration-suite.js';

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
