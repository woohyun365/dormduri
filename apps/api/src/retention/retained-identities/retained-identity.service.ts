import type { PrismaService } from '../../platform/database/prisma.service.js';
import { createRetainedIdentitySnapshotTx } from './create-retained-identity-snapshot.command.js';
import type {
  RetainedIdentityOwnerOptions,
  RetainedIdentitySnapshotInput,
} from './retained-identity.types.js';

export function createRetainedIdentityOwner(
  prisma: PrismaService,
  options: RetainedIdentityOwnerOptions = {},
) {
  return {
    async createRetainedIdentitySnapshot(input: RetainedIdentitySnapshotInput) {
      return prisma.runSerializableTransaction(async (tx) => {
        return createRetainedIdentitySnapshotTx(tx, input, options);
      });
    },
  };
}
