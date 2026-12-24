import { Injectable } from '@nestjs/common';
import type { Campus } from '@repo/database/enums';
import type { Prisma } from '@repo/database/client';
import { RequiredPort } from '../../platform/composition/required-port.js';

/** Whether a season keeps the member's nickname and academic identity as they are. Matching owns the judgment. */
export interface IdentityEditLockPort {
  isLockedBySeason(
    client: Pick<Prisma.TransactionClient, 'seasonParticipant'>,
    user: { id: string; campus: Campus },
    now: Date,
  ): Promise<boolean>;
}

@Injectable()
export class IdentityEditLockRegistry
  extends RequiredPort<IdentityEditLockPort>
  implements IdentityEditLockPort
{
  isLockedBySeason(...args: Parameters<IdentityEditLockPort['isLockedBySeason']>) {
    return this.implementation.isLockedBySeason(...args);
  }
}
