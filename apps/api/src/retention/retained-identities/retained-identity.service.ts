import type { PrismaService } from '../../platform/database/prisma.service.js';
import type { AccountIdentifierSourcePort } from './account-identifier-source.port.js';
import { createRetainedIdentitySnapshotTx } from './create-retained-identity-snapshot.command.js';
import type {
  RetainedIdentityOwnerOptions,
  RetainedIdentitySnapshotInput,
} from './retained-identity.types.js';

export function createRetainedIdentityOwner(
  prisma: PrismaService,
  accountIdentifiers: AccountIdentifierSourcePort,
  options: RetainedIdentityOwnerOptions = {},
) {
  return {
    async createRetainedIdentitySnapshot(input: RetainedIdentitySnapshotInput) {
      return prisma.runSerializableTransaction(async (tx) => {
        return createRetainedIdentitySnapshotTx(tx, accountIdentifiers, input, options);
      });
    },
  };
}
