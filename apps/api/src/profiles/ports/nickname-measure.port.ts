import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import { RequiredPort } from '../../platform/composition/required-port.js';

/** Whether a measure that replaced a nickname still stands: open to an appeal or confirmed. Safety owns the ledger. */
export interface NicknameMeasurePort {
  isAnyStanding(
    client: Pick<Prisma.TransactionClient, 'contentMeasure'>,
    measureIds: readonly string[],
  ): Promise<boolean>;
}

@Injectable()
export class NicknameMeasureRegistry
  extends RequiredPort<NicknameMeasurePort>
  implements NicknameMeasurePort
{
  isAnyStanding(...args: Parameters<NicknameMeasurePort['isAnyStanding']>) {
    return this.implementation.isAnyStanding(...args);
  }
}
