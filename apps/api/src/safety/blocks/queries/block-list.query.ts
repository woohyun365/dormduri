import { Inject, Injectable } from '@nestjs/common';
import { findMemberContext } from '#user/members/context/member-context.reader.js';
import type { BlockListResponse, ListBlocksQuery } from '@repo/shared/social-safety/block';
import type { AuthenticatedUserContext } from '#platform/security/access/auth-actor-context.types.js';
import { PrismaService } from '#platform/database/prisma.service.js';
import {
  BLOCK_PARTICIPATION_PORT,
  type BlockParticipationPort,
} from '#matching/season-participants/ports/block-participation.port.js';
import { BlockPresenter, type BlockListItemView } from '../presenters/block.presenter.js';
import { BlockRepository, type BlockListRecord } from '../repositories/block.repository.js';
import { decodeBlockListCursor } from './block-list.cursor.js';
import { isWithdrawnMember } from '#user/members/relations/member-relation.fragments.js';

@Injectable()
export class BlockListQuery {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: BlockRepository,
    private readonly presenter: BlockPresenter,
    @Inject(BLOCK_PARTICIPATION_PORT)
    private readonly participation: BlockParticipationPort,
  ) {}

  async execute(input: {
    authUser: AuthenticatedUserContext;
    query: ListBlocksQuery;
  }): Promise<BlockListResponse> {
    const now = await this.prisma.getDatabaseNow();
    const activeBlockCount = await this.repository.countActiveForBlocker({
      blockerUserId: input.authUser.id,
    });
    if (activeBlockCount === 0) {
      return this.presenter.toListResponse({
        items: [],
        activeBlockCount,
        hasNextPage: false,
        now,
      });
    }

    const cursor = decodeBlockListCursor(input.query.cursor);
    const rows = await this.repository.findActiveForBlocker({
      blockerUserId: input.authUser.id,
      limit: input.query.limit + 1,
      cursor: cursor ? { blockedAt: new Date(cursor.blockedAt), id: cursor.id } : null,
    });
    const pageRows = rows.slice(0, input.query.limit);
    const visibleNicknames = await this.loadVisibleNicknames({
      viewerUserId: input.authUser.id,
      targetUserIds: pageRows.map((row) => row.blockedUserId),
      now,
    });

    return this.presenter.toListResponse({
      items: pageRows.map((row) => this.toListItem(row, visibleNicknames.get(row.blockedUserId))),
      activeBlockCount,
      hasNextPage: rows.length > input.query.limit,
      now,
    });
  }

  private async loadVisibleNicknames(input: {
    viewerUserId: string;
    targetUserIds: string[];
    now: Date;
  }): Promise<ReadonlyMap<string, string>> {
    if (input.targetUserIds.length === 0) {
      return new Map();
    }

    const viewer = await findMemberContext(this.prisma, input.viewerUserId);
    if (!viewer || viewer.deletedAt) {
      return new Map();
    }

    return this.participation.findVisibleNicknames({
      userIds: input.targetUserIds,
      campus: viewer.campus,
      gender: viewer.gender,
      now: input.now,
    });
  }

  private toListItem(row: BlockListRecord, nickname: string | undefined): BlockListItemView {
    const visible = !isWithdrawnMember(row.blockedUser) && nickname !== undefined;
    return {
      id: row.id,
      blockedUserId: row.blockedUserId,
      blockedAt: row.blockedAt,
      note: row.note,
      visibility: visible ? 'VISIBLE' : 'NO_LONGER_VISIBLE',
      displayName: visible ? nickname : null,
    };
  }
}
