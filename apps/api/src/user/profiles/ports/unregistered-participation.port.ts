import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import type { Gender } from '@repo/database/enums';
import { RequiredPort } from '#platform/composition/required-port.js';

/** Keeps a participation the member has not registered with the member's gender. Matching owns the row. */
export interface UnregisteredParticipationPort {
  followGender(
    tx: Pick<Prisma.TransactionClient, 'seasonParticipant'>,
    input: { userId: string; gender: Gender; now: Date },
  ): Promise<void>;
}

@Injectable()
export class UnregisteredParticipationRegistry
  extends RequiredPort<UnregisteredParticipationPort>
  implements UnregisteredParticipationPort
{
  followGender(...args: Parameters<UnregisteredParticipationPort['followGender']>) {
    return this.implementation.followGender(...args);
  }
}
