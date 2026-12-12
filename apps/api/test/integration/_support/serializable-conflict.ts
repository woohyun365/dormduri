import { vi } from 'vitest';
import { Prisma } from '@repo/database/client';
import type { PrismaService } from '../../../src/platform/database/prisma.service.js';

type RunTransaction = (
  operation: (tx: Prisma.TransactionClient) => Promise<unknown>,
  options?: { isolationLevel?: Prisma.TransactionIsolationLevel },
) => Promise<unknown>;

/**
 * Fails the Serializable transactions that `conflicts` picks by their order since this call (from 0). Each one
 * first runs all of its work and then ends with the conflict Prisma reports for SQLSTATE 40001, so its writes
 * roll back as they do in a real conflict. Returns the number of Serializable transactions seen so far.
 */
export function injectSerializableConflicts(
  prisma: PrismaService,
  conflicts: (order: number) => boolean,
): () => number {
  const run = prisma.$transaction.bind(prisma) as unknown as RunTransaction;
  let seen = 0;
  const inject: RunTransaction = (operation, options) => {
    if (options?.isolationLevel !== Prisma.TransactionIsolationLevel.Serializable) {
      return run(operation, options);
    }
    const order = seen;
    seen += 1;
    return run(async (tx) => {
      const result = await operation(tx);
      if (conflicts(order)) {
        throw new Prisma.PrismaClientKnownRequestError('injected serialization conflict', {
          code: 'P2034',
          clientVersion: Prisma.prismaVersion.client,
        });
      }
      return result;
    }, options);
  };
  vi.spyOn(prisma, '$transaction').mockImplementation(inject as never);
  return () => seen;
}
