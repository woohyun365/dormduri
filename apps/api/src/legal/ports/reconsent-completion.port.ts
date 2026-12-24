import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import { RequiredPort } from '../../platform/composition/required-port.js';

/** What follows a consent that leaves a member nothing pending. Auth owns the sessions and lifts their gate (AU-R156). */
export interface ReconsentCompletionPort {
  /** Runs with the client of the transaction that records the consent, so both commit or neither does. */
  completeReconsent(tx: Prisma.TransactionClient, userId: string): Promise<void>;
}

@Injectable()
export class ReconsentCompletionRegistry
  extends RequiredPort<ReconsentCompletionPort>
  implements ReconsentCompletionPort
{
  completeReconsent(...args: Parameters<ReconsentCompletionPort['completeReconsent']>) {
    return this.implementation.completeReconsent(...args);
  }
}
