import { Module } from '@nestjs/common';
import { RetentionModule } from '#compliance/retention/retention.module.js';
import { MatchRetentionTargetRegistration } from './history/retention/match-retention-targets.js';
import { AuthModule } from '#user/auth/auth.module.js';
import { ChatModule } from '../chat/chat.module.js';
import { ModerationModule } from '#moderation/moderation.module.js';
import { PrismaModule } from '#platform/database/prisma.module.js';
import { ProfileSeasonPortsModule } from '#user/profiles/ports/profile-season-ports.module.js';
import { SeasonParticipantsModule } from '../season-participants/season-participants.module.js';
import { SeasonsModule } from '../seasons/seasons.module.js';
import { MATCHES_EXPORTS } from './composition/matches.exports.js';
import { MATCHES_PROVIDERS } from './composition/matches.providers.js';
import { MatchLifecycleModule } from './lifecycle/match-lifecycle.module.js';
import { MatchesController } from './matches.controller.js';

@Module({
  imports: [
    PrismaModule,
    SeasonsModule,
    SeasonParticipantsModule,
    ChatModule,
    ModerationModule,
    AuthModule,
    MatchLifecycleModule,
    ProfileSeasonPortsModule,
    RetentionModule,
  ],
  controllers: [MatchesController],
  providers: [...MATCHES_PROVIDERS, MatchRetentionTargetRegistration],
  exports: MATCHES_EXPORTS,
})
export class MatchesModule {}
