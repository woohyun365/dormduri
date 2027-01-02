import { Injectable } from '@nestjs/common';
import type { DeleteBlockResponse } from '@repo/shared/social-safety/block';
import type { AuthenticatedUserContext } from '#platform/security/access/auth-actor-context.types.js';
import { PrismaService } from '#platform/database/prisma.service.js';
import { BlockPresenter } from '../presenters/block.presenter.js';
import { deleteCarriedBlocksTx } from '../repositories/carried-block.repository.js';
import { BlockRepository } from '../repositories/block.repository.js';

@Injectable()
export class DeleteBlockCommand {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: BlockRepository,
    private readonly presenter: BlockPresenter,
  ) {}

  async execute(input: {
    authUser: AuthenticatedUserContext;
    targetUserId: string;
  }): Promise<DeleteBlockResponse> {
    const now = await this.prisma.getDatabaseNow();

    // The first statement lifts the block and locks its row. A sign-up that is carrying the block holds the same row
    // (carryUserBlocks.sql), so the copies are deleted only after that sign-up has ended, and a second lift of the same
    // block finds nothing to lift.
    const deleted = await this.prisma.runReadCommittedTransaction(async (tx) => {
      const lifted = await this.repository.liftActiveBetween({
        client: tx,
        blockerUserId: input.authUser.id,
        blockedUserId: input.targetUserId,
        now,
      });
      if (!lifted) {
        return false;
      }

      await this.repository.appendUnblockedEvent({ client: tx, block: lifted, now });
      await deleteCarriedBlocksTx(tx, lifted.id);
      return true;
    });

    return this.presenter.toDeleteResponse({ deleted, now });
  }
}
