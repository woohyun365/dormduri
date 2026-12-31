import { Module } from '@nestjs/common';
import { ChatModule } from '#matching/chat/chat.module.js';
import { MatchesModule } from '#matching/matches/matches.module.js';
import { MetricSourcePortsModule } from '#engagement/product-metrics/ports/metric-source-ports.module.js';
import { PrismaModule } from '#platform/database/prisma.module.js';
import { SeasonParticipantsModule } from '#matching/season-participants/season-participants.module.js';
import { BookmarkModule } from '#matching/bookmarks/bookmark.module.js';
import { BlockService } from './application/block.service.js';
import { PublicProfilesModule } from '#matching/public-profiles/public-profiles.module.js';
import { BlockController } from './block.controller.js';
import { CreateBlockCommand } from './commands/create-block.command.js';
import { DeleteBlockCommand } from './commands/delete-block.command.js';
import { NewBlockCountRegistration } from './metrics/new-block-count.registration.js';
import { BlockTargetPolicyEvaluator } from './policies/block-target-policy.evaluator.js';
import { BlockPresenter } from './presenters/block.presenter.js';
import { BlockListQuery } from './queries/block-list.query.js';
import { BlockVisibilityRegistration } from './queries/block-visibility.registration.js';
import { BlockVisibilityQuery } from './queries/block-visibility.query.js';
import { BlockRepository } from './repositories/block.repository.js';
import { BlockSideEffectService } from './side-effects/block-side-effect.service.js';

@Module({
  imports: [
    PrismaModule,
    MetricSourcePortsModule,
    SeasonParticipantsModule,
    BookmarkModule,
    MatchesModule,
    ChatModule,
    PublicProfilesModule,
  ],
  controllers: [BlockController],
  providers: [
    BlockService,
    CreateBlockCommand,
    DeleteBlockCommand,
    BlockListQuery,
    BlockVisibilityQuery,
    BlockVisibilityRegistration,
    BlockTargetPolicyEvaluator,
    BlockRepository,
    BlockPresenter,
    BlockSideEffectService,
    NewBlockCountRegistration,
  ],
  exports: [BlockService],
})
export class BlockModule {}
